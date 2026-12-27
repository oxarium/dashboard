// The release that runs and the newest one (self-host.md "A new version"): operators of a
// self-hosted server only. The console only asks for an upgrade; the server does it, as
// `install.sh upgrade` does, and goes back by itself when the new release is not healthy.
import { draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { queryOptions } from '@tanstack/svelte-query';
import { instanceKeys } from './backups';

export type InstanceRelease = components['schemas']['InstanceRelease'];

export const releaseQuery = () =>
	queryOptions({
		queryKey: instanceKeys.release,
		queryFn: () => unwrap(draftApi.GET('/v1/instance/release')),
		// The server looks once a day. While it upgrades, a page left open follows it.
		refetchInterval: (query) =>
			query.state.data?.upgrade?.state === 'running' ? 2_000 : 10 * 60_000
	});

export const upgradeTo = (version: string) =>
	unwrap(draftApi.POST('/v1/instance/release/upgrade', { body: { version } }));

/** The guide's line, for a server that cannot do it by itself. */
export const upgradeCommand = (version: string) =>
	`curl -fsSL https://github.com/oxarium/oxarium/releases/download/v${version}/install.sh | sudo sh -s -- upgrade --version ${version}`;

/** What the page says about the newest release. */
export type ReleaseNews = {
	kind: 'newer' | 'running' | 'failed';
	version: string;
	error: string | null;
};

/** Null: the newest one runs, or the server has not heard of any. */
export function releaseNews(release: InstanceRelease): ReleaseNews | null {
	const { newest, upgrade } = release;
	if (upgrade?.state === 'running')
		return { kind: 'running', version: upgrade.version, error: null };
	// One that failed is over once there is a release after it.
	if (upgrade && (!newest || newest.version === upgrade.version))
		return { kind: 'failed', version: upgrade.version, error: upgrade.error };
	return newest ? { kind: 'newer', version: newest.version, error: null } : null;
}
