// The installation's settings that `install` may have skipped (self-host.md "Settings after
// install"). The console edits the storage group: the bucket that backups go to.
import { draftApi, unwrap } from '#lib/api/client.js';
import { queryOptions } from '@tanstack/svelte-query';
import { instanceKeys } from './backups';

export type InstanceSetting = {
	group: 'smtp' | 'storage' | 'oauth' | 'telegram' | 'analytics' | 'sandboxes';
	/**
	 * `environment`: set in the server's env file and read-only here. `server`: nobody gave a
	 * bucket, the backups are on the server's own disk (`values.pitr_days` back).
	 */
	source: 'environment' | 'api' | 'server' | 'unset';
	/** false between a change and the restart that applies it. */
	applied: boolean;
	values: Record<string, unknown>;
	secrets: Record<string, 'set' | 'unset'>;
	updated_at?: string | null;
	updated_by?: string | null;
};

export type StorageInput = {
	endpoint: string;
	region: string;
	bucket: string;
	prefix: string;
	force_path_style: boolean;
	access_key_id: string;
	/** Write-only; left out, the stored one stays. */
	secret_access_key?: string;
};

/** The bucket is the `storage` group of `/v1/instance/settings/{group}`. */
const STORAGE = { params: { path: { group: 'storage' as const } } };

/** What sets the server's bucket from a shell (operators), as the console's own form does. */
export const STORAGE_COMMAND = 'oxa settings storage';

export const storageQuery = () =>
	queryOptions({
		queryKey: instanceKeys.setting('storage'),
		queryFn: async () =>
			(await unwrap(draftApi.GET('/v1/instance/settings/{group}', STORAGE))) as InstanceSetting
	});

/** Checked live before anything is stored (a test object written, read and deleted). */
export const putStorage = async (values: StorageInput) =>
	(await unwrap(
		draftApi.PUT('/v1/instance/settings/{group}', { ...STORAGE, body: values })
	)) as InstanceSetting;

/** What all sandboxes of a server have together: MiB, 0 for none, null for a quarter of it. */
const SANDBOXES = { params: { path: { group: 'sandboxes' as const } } };

export const sandboxesQuery = () =>
	queryOptions({
		queryKey: instanceKeys.setting('sandboxes'),
		queryFn: async () =>
			(await unwrap(draftApi.GET('/v1/instance/settings/{group}', SANDBOXES))) as InstanceSetting
	});

export const putSandboxes = async (memoryMb: number | null) =>
	(await unwrap(
		draftApi.PUT('/v1/instance/settings/{group}', { ...SANDBOXES, body: { memory_mb: memoryMb } })
	)) as InstanceSetting;

export const text = (setting: InstanceSetting | undefined, key: string): string => {
	const value = setting?.values[key];
	return typeof value === 'string' ? value : '';
};
