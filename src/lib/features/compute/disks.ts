// What stays when a new version of a service starts (contract compute.md, "Disks"): folders of the
// project's own services, each on a disk that one environment has. An app from the store has those
// of its compose file (../apps).
import { draftApi, unwrap } from '#lib/api/client.js';
import { addErrorCopy, notOnServer } from '#lib/api/errors.js';
import { keys } from '#lib/api/keys.js';
import { queryClient } from '#lib/api/query-client.js';
import type { components } from '#lib/api/schema-draft.js';
import { setVariable } from '#lib/features/variables/api.js';
import { m } from '#lib/paraglide/messages.js';
import { keepPreviousData, queryOptions } from '@tanstack/svelte-query';
import { computeKeys, type Deployment } from './api';
import { nameOfDisk } from './definition-form';
import { definitionKeys, definitionsQuery, updateDefinition } from './definitions-api';

export type Disk = components['schemas']['Disk'];
/** A service that keeps its data in a file beside its code, and the folder that would hold it. */
export type FileBeside = components['schemas']['DeploymentNeeds']['disks'][number];

addErrorCopy({ volume_in_use: m.error_volume_in_use });

/** `running` are the deployments that run: one can bring a disk, or leave one behind. */
export const disksQuery = (environmentId: string, running?: string) =>
	queryOptions({
		queryKey: [...computeKeys.disks(environmentId), running] as const,
		queryFn: async (): Promise<Disk[]> => {
			try {
				const { data } = await unwrap(
					draftApi.GET('/v1/environments/{environment_id}/disks', {
						params: { path: { environment_id: environmentId } }
					})
				);
				return data;
			} catch (error) {
				// An older server has none.
				if (notOnServer(error)) return [];
				throw error;
			}
		},
		enabled: running !== undefined,
		placeholderData: keepPreviousData
	});

/** One that no service uses any more. It is there for one more day. */
export async function deleteDisk(
	environmentId: string,
	diskId: string,
	confirmName: string
): Promise<void> {
	await unwrap(
		draftApi.DELETE('/v1/environments/{environment_id}/disks/{disk_id}', {
			params: { path: { environment_id: environmentId, disk_id: diskId } },
			body: { confirm_name: confirmName }
		})
	);
}

/** Folders that the deployment has put on a disk. */
export const madeDisks = ({ needs }: Pick<Deployment, 'needs'>): string[] =>
	(needs?.disks ?? []).flatMap((one) => (one.made && one.path ? [one.path] : []));

/** What the next deployment begins without. A file that the code only reads comes with the code. */
export const leftBehind = ({ needs }: Pick<Deployment, 'needs'>): FileBeside[] =>
	(needs?.disks ?? []).filter((one) => !one.made && !one.only_read);

/**
 * The folder of the file becomes a disk of its service, and the variables lead there. Both count
 * from the next deployment on. false: a variable waits for somebody's approval.
 */
export async function keepOnDisk(
	projectId: string,
	environmentId: string,
	{ service_name, path, variables }: FileBeside & { path: string }
): Promise<boolean> {
	const services = await queryClient.fetchQuery({ ...definitionsQuery(projectId), staleTime: 0 });
	const service = services.find((one) => one.name === service_name);
	const disks = service?.config.disks ?? {};
	try {
		if (service && !Object.values(disks).includes(path))
			await updateDefinition(service.id, {
				config: { disks: { ...disks, [nameOfDisk(path, Object.keys(disks))]: path } }
			});
		let set = true;
		for (const [key, value] of Object.entries(variables))
			if ((await setVariable(environmentId, key, { value })).kind === 'pending') set = false;
		return set;
	} finally {
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: definitionKeys.list(projectId) }),
			queryClient.invalidateQueries({ queryKey: keys.variables(environmentId) })
		]);
	}
}
