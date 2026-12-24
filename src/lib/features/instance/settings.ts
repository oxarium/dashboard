// The installation's settings that `install` may have skipped (self-host.md "Settings after
// install"). The console edits the storage group: the bucket that backups go to.
import { proposalApi, unwrap } from '#lib/api/client.js';
import { queryOptions } from '@tanstack/svelte-query';
import { instanceKeys } from './backups';

export type InstanceSetting = {
	group: 'smtp' | 'storage' | 'oauth' | 'telegram' | 'analytics';
	/** `environment`: set in the server's env file and read-only here. */
	source: 'environment' | 'api' | 'unset';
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

export const storageQuery = () =>
	queryOptions({
		queryKey: instanceKeys.setting('storage'),
		queryFn: async () =>
			(await unwrap(proposalApi.GET('/v1/instance/settings/storage'))) as InstanceSetting
	});

/** Checked live before anything is stored (a test object written, read and deleted). */
export const putStorage = async (values: StorageInput) =>
	(await unwrap(
		proposalApi.PUT('/v1/instance/settings/storage', { body: values })
	)) as InstanceSetting;

export const text = (setting: InstanceSetting | undefined, key: string): string => {
	const value = setting?.values[key];
	return typeof value === 'string' ? value : '';
};
