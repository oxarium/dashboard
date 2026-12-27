// Redis, MySQL and others from the catalogue, added to one's own project (contract addons.md): the
// project gets variables that lead to them. Called only when `/v1/meta` lists `addons`.
import { draftApi, unwrap, unwrapApplied } from '#lib/api/client.js';
import { addErrorCopy, hasCode } from '#lib/api/errors.js';
import { keys } from '#lib/api/keys.js';
import { queryClient } from '#lib/api/query-client.js';
import type { components } from '#lib/api/schema-draft.js';
import { asked, type DiskHolder } from '#lib/features/apps/backups.js';
import { computeKeys, IN_FLIGHT } from '#lib/features/compute/api.js';
import { documentVisible } from '#lib/features/fleet/live.js';
import { m } from '#lib/paraglide/messages.js';
import { keepPreviousData, queryOptions } from '@tanstack/svelte-query';

type S = components['schemas'];
export type Addon = S['Addon'];
export type AddonVariable = S['AddonVariable'];
export type AddonCheck = S['AddonCheck'];
export type AddonRequest = S['AddAddonRequest'];
export type AddonChange = S['ChangeAddonRequest'];

addErrorCopy({ addon_limit_reached: m.error_addon_limit_reached });

export const addonKeys = {
	list: (environmentId: string) => ['environment', environmentId, 'addons'] as const,
	check: (environmentId: string, request: AddonRequest) =>
		['environment', environmentId, 'addons', 'check', request] as const,
	backups: (addonId: string) => ['addon', addonId, 'backups'] as const
};

/** Something of it is on its way: its first start, a newer version, other settings. */
export const moving = (addon: Pick<Addon, 'latest_deployment'>): boolean =>
	addon.latest_deployment !== null && IN_FLIGHT.has(addon.latest_deployment.status);

export const addonsQuery = (environmentId: string) =>
	queryOptions({
		queryKey: addonKeys.list(environmentId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/environments/{environment_id}/addons', {
						params: { path: { environment_id: environmentId } }
					})
				)
			).data,
		refetchInterval: ({ state: { data } }) =>
			data?.some(moving) && documentVisible() ? 2_000 : false
	});

/** What adding it would make, and what it and its variables would be called. Makes nothing. */
export const checkAddonQuery = (environmentId: string, request: AddonRequest) =>
	queryOptions({
		queryKey: addonKeys.check(environmentId, request),
		queryFn: () =>
			unwrap(
				draftApi.POST('/v1/environments/{environment_id}/addons/check', {
					params: { path: { environment_id: environmentId } },
					body: request
				})
			),
		placeholderData: keepPreviousData,
		// The names that are free change with every one that is added.
		staleTime: 0,
		gcTime: 60_000,
		retry: (count, error) => !hasCode(error, 'validation_failed') && count < 2
	});

const one = (addonId: string) => ({ params: { path: { addon_id: addonId } } });

export const addAddon = (environmentId: string, request: AddonRequest) =>
	unwrapApplied(
		draftApi.POST('/v1/environments/{environment_id}/addons', {
			params: { path: { environment_id: environmentId } },
			body: request
		})
	);
export const changeAddon = (addonId: string, change: AddonChange) =>
	unwrapApplied(draftApi.PATCH('/v1/addons/{addon_id}', { ...one(addonId), body: change }));
export const removeAddon = (addonId: string, confirmName: string) =>
	unwrapApplied(
		draftApi.DELETE('/v1/addons/{addon_id}', {
			...one(addonId),
			body: { confirm_name: confirmName }
		})
	);
/** Within a day after somebody removed it, with the disks it had. */
export const recoverAddon = (addonId: string) =>
	unwrapApplied(draftApi.POST('/v1/addons/{addon_id}/recover', one(addonId)));

/** The values of its variables with the passwords in them. Audited; never kept in the cache. */
export const revealVariables = async (addonId: string): Promise<ReadonlyMap<string, string>> => {
	const { data } = await unwrap(
		draftApi.POST('/v1/addons/{addon_id}/variables/reveal', one(addonId))
	);
	return new Map(data.map(({ key, value }) => [key, value]));
};

export function addonDisks(addonId: string): DiskHolder {
	const path = one(addonId);
	const backups = '/v1/addons/{addon_id}/backups';
	const restore = '/v1/addons/{addon_id}/restore';
	return {
		key: addonKeys.backups(addonId),
		list: () => unwrap(draftApi.GET(backups, path)),
		backUp: () => asked(draftApi.POST(backups, path)),
		change: (settings) => asked(draftApi.PATCH(backups, { ...path, body: settings })),
		restore: (backupId, version) =>
			asked(draftApi.POST(restore, { ...path, body: { backup_id: backupId, version } })),
		undo: () => asked(draftApi.DELETE(restore, path)),
		update: async (change) =>
			(await unwrap(draftApi.POST('/v1/addons/{addon_id}/update', { ...path, body: change })))
				.deployment_id
	};
}

/** What the environment has, runs and passes on, asked for once more. */
export const refreshAddons = (environmentId: string) =>
	Promise.all([
		queryClient.invalidateQueries({ queryKey: addonKeys.list(environmentId) }),
		queryClient.invalidateQueries({ queryKey: computeKeys.all(environmentId) }),
		queryClient.invalidateQueries({ queryKey: keys.variables(environmentId) }),
		queryClient.invalidateQueries({ queryKey: ['addon'] })
	]);
