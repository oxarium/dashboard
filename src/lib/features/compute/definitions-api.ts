// Service definitions of a project and new deployments, from the released contract
// (compute.md, "Services" and "Deployments"). Kept apart from `./api` so the project
// settings page loads the definitions without the compute screens' code.
import { api, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema.js';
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
export type AppliedMigration = Schemas['AppliedMigration'];

export const KINDS = ['web', 'api', 'worker', 'cron'] as const satisfies readonly DefinitionKind[];
export const BUILDERS = [
	'auto',
	'dockerfile',
	'nextjs',
	'vite',
	'static',
	'node',
	'bun',
	'go',
	'rust',
	'python'
] as const satisfies readonly ServiceBuilder[];

/** `^[a-z][a-z0-9-]{0,19}$`: also part of hostnames and image names. */
export const SERVICE_NAME = /^[a-z][a-z0-9-]{0,19}$/;
/** A deployment takes images by digest only: a tag can move after it was approved. */
export const IMAGE_DIGEST = /^[^\s@]+@sha256:[0-9a-f]{64}$/;
export const COMMIT_SHA = /^[0-9a-f]{40}$/;

export const definitionKeys = {
	list: (projectId: string) => ['project', projectId, 'services'] as const,
	migrations: (databaseId: string) => ['database', databaseId, 'migrations'] as const
};

export const definitionsQuery = (projectId: string) =>
	queryOptions({
		queryKey: definitionKeys.list(projectId),
		queryFn: async () =>
			(
				await unwrap(
					api.GET('/v1/projects/{project_id}/services', {
						params: { path: { project_id: projectId } }
					})
				)
			).data
	});

export function createDefinition(
	projectId: string,
	body: DefinitionInput & { name: string; kind: DefinitionKind }
): Promise<ServiceDefinition> {
	return unwrap(
		api.POST('/v1/projects/{project_id}/services', {
			params: { path: { project_id: projectId } },
			body: body as Schemas['CreateServiceRequest']
		})
	);
}

/** Applies from the next deployment. Keys the repository's oxarium.toml sets cannot be sent. */
export function updateDefinition(
	serviceId: string,
	body: DefinitionInput
): Promise<ServiceDefinition> {
	return unwrap(
		api.PATCH('/v1/services/{service_id}', {
			params: { path: { service_id: serviceId } },
			body: body as Schemas['UpdateServiceRequest']
		})
	);
}

/** Refused with 409 while any environment still runs the service. */
export async function deleteDefinition(serviceId: string, confirmName: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/services/{service_id}', {
			params: { path: { service_id: serviceId } },
			body: { confirm_name: confirmName }
		})
	);
}

/** What a person can deploy from the dashboard: a commit or branch, or images built elsewhere. */
export type DeploySource =
	| { type: 'git'; branch: string }
	| { type: 'git'; sha: string }
	| { type: 'images'; images: Record<string, string> };

/**
 * Always answers the deployment (201): one that needs approval is built and planned first and
 * then waits at `awaiting_approval`.
 */
export function createDeployment(
	environmentId: string,
	source: DeploySource
): Promise<CreatedDeployment> {
	return unwrap(
		api.POST('/v1/environments/{environment_id}/deployments', {
			params: { path: { environment_id: environmentId } },
			body: { source }
		})
	);
}

export const migrationsQuery = (databaseId: string) =>
	queryOptions({
		queryKey: definitionKeys.migrations(databaseId),
		queryFn: async () =>
			(
				await unwrap(
					api.GET('/v1/databases/{database_id}/migrations', {
						params: { path: { database_id: databaseId } }
					})
				)
			).data
	});
