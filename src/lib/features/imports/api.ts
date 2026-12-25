import './errors';
import { api, draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import type { Approval } from '#lib/api/types.js';
import { documentVisible } from '#lib/features/fleet/live.js';
import { queryOptions } from '@tanstack/svelte-query';
import { nextLook, pollInterval, sourceKept } from './status';

type S = components['schemas'];
export type Import = S['Import'];
export type ImportState = S['ImportState'];
export type ImportReport = S['ImportReport'];
export type ImportRequest = S['ImportRequest'];
export type ImportErrorCode = NonNullable<Import['error']>['code'];
/** How the looks at the source stand, after a cutover that brought sessions. */
export type SourceLooks = NonNullable<
	NonNullable<NonNullable<ImportReport['cutover']>['sessions']>['looks']
>;

/**
 * Query keys of imports, under the project's (invalidating a project refreshes its imports).
 * An import's key is its id only: nothing typed into the start form is ever part of a key.
 */
export const importKeys = {
	list: (projectId: string) => ['project', projectId, 'imports'] as const,
	detail: (importId: string) => ['import', importId] as const
};

/** The project's imports, newest first (one page: one open import at a time, a few ended). */
export const importsQuery = (projectId: string) =>
	queryOptions({
		queryKey: importKeys.list(projectId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/imports', {
					params: { path: { project_id: projectId }, query: { limit: 20 } }
				})
			),
		// Short: coming back from an import's page shows where it ended up.
		staleTime: 1_000,
		// The open one moves on its own; the list follows it slowly, the detail page fast.
		refetchInterval: (query) => {
			const open = query.state.data?.data.some((i) => pollInterval(i.state) !== false);
			return open && documentVisible() ? 5_000 : false;
		}
	});

/** One import with its report; polled while it moves, stopped once it rests. */
export const importQuery = (importId: string) =>
	queryOptions({
		queryKey: importKeys.detail(importId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/imports/{import_id}', { params: { path: { import_id: importId } } })
			),
		staleTime: 1_000,
		refetchInterval: (query) => {
			const data = query.state.data;
			if (!data || !documentVisible()) return false;
			// The server looks at the source once a minute.
			const every = pollInterval(data.state) || (sourceKept(data.report) && 60_000);
			return nextLook(every, data.expires_at, Date.now());
		}
	});

/**
 * The cutover's approval, for owners and admins (the only ones who may read approvals). Polled
 * with the import, which says when it was decided.
 */
export const cutoverApprovalQuery = (approvalId: string) =>
	queryOptions({
		queryKey: ['approval', approvalId] as const,
		queryFn: (): Promise<Approval> =>
			unwrap(
				api.GET('/v1/approvals/{approval_id}', { params: { path: { approval_id: approvalId } } })
			),
		staleTime: 5_000
	});

/**
 * Starts an import. The body holds the source secrets: it goes into this one request and
 * nowhere else (no mutation cache, no query key, no log line).
 */
export function startImport(projectId: string, body: ImportRequest): Promise<Import> {
	return unwrap(
		draftApi.POST('/v1/projects/{project_id}/imports', {
			params: { path: { project_id: projectId } },
			body
		})
	);
}

export function cancelImport(importId: string): Promise<Import> {
	return unwrap(
		draftApi.POST('/v1/imports/{import_id}/cancel', { params: { path: { import_id: importId } } })
	);
}

/**
 * Always answers an approval (`migration.cutover`): nothing is written before it is approved. With
 * `sessions` the source's users stay signed in, which is what the server does when nothing is said.
 */
export function requestCutover(importId: string, sessions: boolean): Promise<Approval> {
	return unwrap(
		draftApi.POST('/v1/imports/{import_id}/cutover', {
			params: { path: { import_id: importId } },
			...(sessions ? {} : { body: { sessions } })
		})
	) as Promise<Approval>;
}

/** Ends the looks at the source of a completed import, and erases the connection to it. */
export async function eraseSource(importId: string): Promise<void> {
	await unwrap(
		draftApi.DELETE('/v1/imports/{import_id}/source', {
			params: { path: { import_id: importId } }
		})
	);
}
