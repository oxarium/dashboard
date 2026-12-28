// Apps from docker-compose (contract apps.md): the catalogue, a compose file looked at before
// anything is made, the install, and what a project that is an app knows about itself. Called only
// when `/v1/meta` lists `apps`.
import { PUBLIC_API_URL } from '$app/env/public';
import { draftApi, unwrap } from '#lib/api/client.js';
import { addErrorCopy, hasCode } from '#lib/api/errors.js';
import { queryClient } from '#lib/api/query-client.js';
import type { components } from '#lib/api/schema-draft.js';
import type { Database } from '#lib/api/types.js';
import { computeKeys } from '#lib/features/compute/api.js';
import { isTransitional } from '#lib/features/databases/status.js';
import { m } from '#lib/paraglide/messages.js';
import { keepPreviousData, queryOptions } from '@tanstack/svelte-query';

type S = components['schemas'];
export type AppSummary = S['AppSummary'];
export type AppCategory = S['AppCategory'];
export type App = S['App'];
export type AppQuestion = S['AppQuestion'];
export type AppSource = S['AppSource'];
/** What can be looked at: also the file that a build has found in its project's repository. */
export type CheckSource = Omit<S['CheckAppRequest'], 'project_id'>;
export type AppCheck = S['AppCheck'];
export type AppPort = S['AppPort'];
export type AppRelease = S['AppRelease'];
export type AppFinding = S['AppFinding'];
export type AppDatabase = S['AppDatabase'];
export type AppInstalled = S['AppInstalled'];
export type ProjectApp = S['ProjectApp'];
export type AppSourceText = S['AppSourceText'];
export type AppTranslations = S['AppTranslations'];
/** The released types do not know the database's kind yet; no page reads it. */
export type AppsDatabase = Omit<S['AppsDatabase'], 'database'> & { database: Database };
/** The content of `oxarium.json`, as somebody wrote it. */
export type AppSettings = Record<string, unknown>;

addErrorCopy({
	compose_invalid: m.error_compose_invalid,
	compose_not_supported: m.error_compose_not_supported,
	volume_in_use: m.error_volume_in_use
});

/** The logos come from the API (the mock sends files of its own). */
export const logoSrc = (url: string): string =>
	url.startsWith('/v1/') ? `${PUBLIC_API_URL}${url}` : url;

export const appKeys = {
	catalogue: ['apps'] as const,
	app: (slug: string) => ['apps', slug] as const,
	check: (workspaceId: string, source: CheckSource, projectId?: string) =>
		['workspace', workspaceId, 'apps', 'check', projectId ?? '', source] as const,
	database: (workspaceId: string) => ['workspace', workspaceId, 'apps', 'database'] as const,
	/** Under the project, so that what refreshes the project refreshes this. */
	project: (projectId: string) => ['project', projectId, 'app'] as const,
	source: (projectId: string) => ['project', projectId, 'app', 'source'] as const,
	backups: (projectId: string) => ['project', projectId, 'app', 'backups'] as const
};

export const appsQuery = () =>
	queryOptions({
		queryKey: appKeys.catalogue,
		queryFn: async () => (await unwrap(draftApi.GET('/v1/apps'))).data,
		// The server looks for a newer catalogue once a day.
		staleTime: 10 * 60_000
	});

export const appQuery = (slug: string) =>
	queryOptions({
		queryKey: appKeys.app(slug),
		queryFn: () =>
			unwrap(draftApi.GET('/v1/apps/{app_slug}', { params: { path: { app_slug: slug } } })),
		staleTime: 10 * 60_000
	});

/**
 * What an install of `source` makes and what stands in its way. Makes nothing. The last answer
 * stays on screen while the next one is asked for (every pause in typing asks).
 */
export const checkQuery = (workspaceId: string, source: CheckSource, projectId?: string) =>
	queryOptions({
		queryKey: appKeys.check(workspaceId, source, projectId),
		queryFn: () =>
			unwrap(
				draftApi.POST('/v1/workspaces/{workspace_id}/apps/check', {
					params: { path: { workspace_id: workspaceId } },
					body: { ...source, ...(projectId ? { project_id: projectId } : {}) }
				})
			),
		placeholderData: keepPreviousData,
		staleTime: 60_000,
		gcTime: 60_000,
		// A file that cannot be read stays so until it is changed.
		retry: (count, error) => !hasCode(error, 'compose_invalid', 'validation_failed') && count < 2
	});

export function installApp(
	workspaceId: string,
	source: AppSource & { name: string }
): Promise<AppInstalled> {
	return unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/apps', {
			params: { path: { workspace_id: workspaceId } },
			body: source
		})
	);
}

/** The Postgres that the workspace's apps share, or null until the first app needs it (404). */
export const appsDatabaseQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: appKeys.database(workspaceId),
		queryFn: async (): Promise<AppsDatabase | null> => {
			try {
				return (await unwrap(
					draftApi.GET('/v1/workspaces/{workspace_id}/apps/database', {
						params: { path: { workspace_id: workspaceId } }
					})
				)) as AppsDatabase;
			} catch (error) {
				if (hasCode(error, 'not_found')) return null;
				throw error;
			}
		},
		refetchInterval: (query) => (isTransitional(query.state.data?.database.status) ? 5_000 : false)
	});

export const projectAppQuery = (projectId: string) =>
	queryOptions({
		queryKey: appKeys.project(projectId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/app', {
					params: { path: { project_id: projectId } }
				})
			),
		staleTime: 30_000
	});

/** The file as it was installed, to change it and send it back. */
export const appSourceQuery = (projectId: string) =>
	queryOptions({
		queryKey: appKeys.source(projectId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/app/source', {
					params: { path: { project_id: projectId } }
				})
			),
		// There may be a password in it: gone when the page is.
		gcTime: 0
	});

/** What runs, and what the project knows of its app, asked for once more. */
export const refreshApp = (projectId: string, environmentId: string) =>
	Promise.all([
		queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
		queryClient.invalidateQueries({ queryKey: computeKeys.all(environmentId) })
	]);

/** The newer revision of the catalogue, or an own file as somebody changed it. */
export async function updateApp(
	projectId: string,
	change: S['UpdateAppRequest'] = {}
): Promise<string> {
	const { deployment_id } = await unwrap(
		draftApi.POST('/v1/projects/{project_id}/app/update', {
			params: { path: { project_id: projectId } },
			body: change
		})
	);
	return deployment_id;
}

/** A disk that the newest file no longer names. It is gone after a day. */
export async function deleteAppVolume(
	projectId: string,
	volumeId: string,
	confirmName: string
): Promise<void> {
	await unwrap(
		draftApi.DELETE('/v1/projects/{project_id}/app/volumes/{volume_id}', {
			params: { path: { project_id: projectId, volume_id: volumeId } },
			body: { confirm_name: confirmName }
		})
	);
}
