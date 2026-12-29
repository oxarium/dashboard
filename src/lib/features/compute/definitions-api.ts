// Service definitions of a project and new deployments, from the contract
// (compute.md, "Services" and "Deployments"). Kept apart from `./api` so the project
// settings page loads the definitions without the compute screens' code.
import { draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { queryOptions } from '@tanstack/svelte-query';
import './errors';

type Schemas = components['schemas'];
export type ServiceDefinition = Schemas['Service'];
export type ServiceConfig = Schemas['ServiceConfig'];
/**
 * What a request may send. The generated types make every field with a default required, which
 * is true of answers only: "every field is optional; detection fills what is missing".
 */
export type ServiceConfigInput = Partial<ServiceConfig>;
export type DefinitionInput = { root?: string; config?: ServiceConfigInput };
export type ServiceBuilder = Schemas['ServiceBuilder'];
export type DefinitionKind = Schemas['ServiceKind'];
export type CreatedDeployment = Schemas['DeploymentCreated'];

export const KINDS = ['web', 'api', 'worker', 'cron'] as const satisfies readonly DefinitionKind[];
export const BUILDERS = [
	'auto',
	'dockerfile',
	'php',
	'nextjs',
	'vite',
	'static',
	'node',
	'bun',
	'go',
	'rust',
	'python',
	'ruby'
] as const satisfies readonly ServiceBuilder[];

/** `^[a-z][a-z0-9-]{0,19}$`: also part of hostnames and image names. */
export const SERVICE_NAME = /^[a-z][a-z0-9-]{0,19}$/;
/** A deployment takes images by digest only: a tag can move after it was approved. */
export const IMAGE_DIGEST = /^[^\s@]+@sha256:[0-9a-f]{64}$/;
export const COMMIT_SHA = /^[0-9a-f]{40}$/;

export const definitionKeys = {
	list: (projectId: string) => ['project', projectId, 'services'] as const,
	found: (projectId: string) => ['project', projectId, 'services', 'found'] as const
};

export const definitionsQuery = (projectId: string) =>
	queryOptions({
		queryKey: definitionKeys.list(projectId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/projects/{project_id}/services', {
						params: { path: { project_id: projectId } }
					})
				)
			).data
	});

/** Of several apps in the project's repository, those that no service runs. */
export const foundQuery = (projectId: string) =>
	queryOptions({
		queryKey: definitionKeys.found(projectId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/projects/{project_id}/services', {
						params: { path: { project_id: projectId } }
					})
				)
			).found ?? []
	});

/** Held for approval (`202`) only when an API token asks, as in the next one. */
export function createDefinition(
	projectId: string,
	body: DefinitionInput & { name: string; kind: DefinitionKind }
): Promise<ServiceDefinition> {
	return unwrap(
		draftApi.POST('/v1/projects/{project_id}/services', {
			params: { path: { project_id: projectId } },
			body: body as Schemas['CreateServiceRequest']
		})
	) as Promise<ServiceDefinition>;
}

/** Applies from the next deployment. Keys the repository's oxarium.toml sets cannot be sent. */
export function updateDefinition(
	serviceId: string,
	body: DefinitionInput
): Promise<ServiceDefinition> {
	return unwrap(
		draftApi.PATCH('/v1/services/{service_id}', {
			params: { path: { service_id: serviceId } },
			body: body as Schemas['UpdateServiceRequest']
		})
	) as Promise<ServiceDefinition>;
}

/** It stops in every environment in the same step. 409 while a deployment with it is under way. */
export async function deleteService(serviceId: string, confirmName: string): Promise<void> {
	await unwrap(
		draftApi.DELETE('/v1/services/{service_id}', {
			params: { path: { service_id: serviceId } },
			body: { confirm_name: confirmName, everywhere: true }
		})
	);
}

/** A compose file of the repository that runs from now on, and what somebody says about it. */
export type ChosenFile = { compose_file: string } & Pick<
	Schemas['CreateDeploymentRequest']['source'],
	'settings' | 'values' | 'managed'
>;
/** What a person can deploy from the dashboard: a commit or branch, or images built elsewhere. */
export type DeploySource =
	| (({ type: 'git' } | { type: 'git'; branch: string } | { type: 'git'; sha: string }) &
			Partial<ChosenFile>)
	| { type: 'images'; images: Record<string, string> };

/**
 * Always answers the deployment (201): one that needs approval is built and planned first and
 * then waits at `awaiting_approval`. `empty_disks`: those that went with a lost server do not come
 * back from the newest backup first. `without_backup`: what runs a compose file begins without the
 * one of its disks. `apps`: of several in one repository, the ones that run.
 */
export function createDeployment(
	environmentId: string,
	source: DeploySource,
	more: { empty_disks?: boolean; without_backup?: boolean; apps?: string[] } = {}
): Promise<CreatedDeployment> {
	return unwrap(
		draftApi.POST('/v1/environments/{environment_id}/deployments', {
			params: { path: { environment_id: environmentId } },
			body: { source, ...more }
		})
	);
}
