// Sandboxes (contract sandboxes.md): containers for code that nobody has read yet. They get nothing
// of the project, live for a while and leave nothing behind.
import { draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { documentVisible } from '#lib/features/fleet/live.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import '#lib/features/compute/errors.js';
import './errors';

type Schemas = components['schemas'];
export type Sandbox = Schemas['Sandbox'];
export type SandboxPort = Schemas['SandboxPort'];
export type SandboxEnd = NonNullable<Sandbox['end']>;
/** What is not said the server decides: the image, and memory that has room. */
export type NewSandbox = Pick<Schemas['CreateSandboxRequest'], 'timeout_s' | 'internet'> &
	Partial<Pick<Schemas['CreateSandboxRequest'], 'image' | 'memory_mb'>>;

export const sandboxKeys = {
	living: (environmentId: string) => ['environment', environmentId, 'sandboxes', 'living'] as const,
	ended: (environmentId: string) => ['environment', environmentId, 'sandboxes', 'ended'] as const,
	one: (sandboxId: string) => ['sandbox', sandboxId] as const
};

const environment = (environmentId: string) => ({ environment_id: environmentId });
const path = (sandboxId: string) => ({ params: { path: { sandbox_id: sandboxId } } });

/** A page that is looked at follows them: quickly while one is starting. */
const pace = (states: readonly Sandbox['state'][]) => () =>
	!documentVisible() || states.every((state) => state === 'ended')
		? false
		: states.includes('starting')
			? 1_500
			: 15_000;

/** Those that live, the newest first. A server has room for a hundred at most, on two pages. */
export const livingQuery = (environmentId: string) =>
	queryOptions({
		queryKey: sandboxKeys.living(environmentId),
		queryFn: async (): Promise<Sandbox[]> => {
			const found = new Map<string, Sandbox>();
			// In this order: one that begins to run in between is found twice, not missed.
			for (const state of ['starting', 'running'] as const) {
				let cursor: string | null = null;
				do {
					const page: Schemas['SandboxList'] = await unwrap(
						draftApi.GET('/v1/environments/{environment_id}/sandboxes', {
							params: {
								path: environment(environmentId),
								query: { state, limit: 100, ...(cursor ? { cursor } : {}) }
							}
						})
					);
					for (const one of page.data) found.set(one.id, one);
					cursor = page.next_cursor;
				} while (cursor);
			}
			return [...found.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
		},
		staleTime: 5_000,
		// One that somebody else has made is seen too, a little later.
		refetchInterval: (query) => pace(['running', ...(query.state.data ?? []).map((s) => s.state)])()
	});

/** Those of the last seven days, a page at a time. */
export const endedQuery = (environmentId: string) =>
	infiniteQueryOptions({
		queryKey: sandboxKeys.ended(environmentId),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/environments/{environment_id}/sandboxes', {
					params: {
						path: environment(environmentId),
						query: { state: 'ended', limit: 20, ...(pageParam ? { cursor: pageParam } : {}) }
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined,
		staleTime: 5_000
	});

export const sandboxQuery = (sandboxId: string) =>
	queryOptions({
		queryKey: sandboxKeys.one(sandboxId),
		queryFn: () => unwrap(draftApi.GET('/v1/sandboxes/{sandbox_id}', path(sandboxId))),
		staleTime: 1_000,
		refetchInterval: (query) => (query.state.data ? pace([query.state.data.state])() : false)
	});

/** It is there at once, and starts while its page is open. */
export const makeSandbox = (environmentId: string, wanted: NewSandbox): Promise<Sandbox> =>
	unwrap(
		draftApi.POST('/v1/environments/{environment_id}/sandboxes', {
			params: { path: environment(environmentId) },
			body: { cpus: 1, disk_mb: 1024, folder: '/work', ...wanted, wait_s: 0 }
		})
	);

/** So long from now on; it never takes time away. */
export const extendSandbox = (sandboxId: string, seconds: number): Promise<Sandbox> =>
	unwrap(
		draftApi.POST('/v1/sandboxes/{sandbox_id}/extend', {
			...path(sandboxId),
			body: { timeout_s: seconds }
		})
	);

export async function endSandbox(sandboxId: string): Promise<void> {
	await unwrap(draftApi.DELETE('/v1/sandboxes/{sandbox_id}', path(sandboxId)));
}

/** An address for a port of it, with the key that opens it. The same port has the same one again. */
export const openPort = (
	sandboxId: string,
	port: number,
	asLocalhost: boolean
): Promise<SandboxPort> =>
	unwrap(
		draftApi.POST('/v1/sandboxes/{sandbox_id}/ports', {
			...path(sandboxId),
			body: { port, as_localhost: asLocalhost }
		})
	);
