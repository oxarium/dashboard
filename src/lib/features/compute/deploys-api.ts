// How a project deploys: its deploy settings and its GitHub repository (contract iteration 4,
// `compute.md`: "GitHub", "Preview environments"). Kept apart from `./api` so the project
// settings page does not load the compute screens' code.
import { draftApi, unwrap } from '#lib/api/client.js';
import { hasCode } from '#lib/api/errors.js';
import type { components } from '#lib/api/schema-draft.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import './errors';

type Schemas = components['schemas'];
export type DeploySettings = Schemas['DeploySettings'];
export type UpdateDeploySettings = Schemas['UpdateDeploySettingsRequest'];
/** Who may start sandboxes in a project (contract sandboxes.md, "Who may"). */
export type SandboxUse = NonNullable<DeploySettings['sandboxes']>;
export type RepositoryLink = Schemas['RepositoryLink'];
export type LinkRepository = Schemas['LinkRepositoryRequest'];
export type PreviewMode = RepositoryLink['previews'];
export type GithubInstallation = Schemas['GithubInstallation'];
export type GithubApp = Schemas['GithubApp'];
export type GithubRepository = Schemas['GithubRepository'];
export type RegistryCredential = Schemas['RegistryCredentialList']['data'][number];

export const PREVIEW_MODES = ['pull_requests', 'all_branches', 'off'] as const;

export const deployKeys = {
	settings: (projectId: string) => ['project', projectId, 'deploy-settings'] as const,
	repository: (projectId: string) => ['project', projectId, 'repository'] as const,
	registries: (projectId: string) => ['project', projectId, 'registries'] as const,
	installations: (workspaceId: string) => ['workspace', workspaceId, 'github'] as const,
	repositories: (workspaceId: string, installationId: number, q: string) =>
		['workspace', workspaceId, 'github', installationId, q] as const
};

export const deploySettingsQuery = (projectId: string) =>
	queryOptions({
		queryKey: deployKeys.settings(projectId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/deploy-settings', {
					params: { path: { project_id: projectId } }
				})
			)
	});

export function updateDeploySettings(
	projectId: string,
	body: UpdateDeploySettings
): Promise<DeploySettings> {
	return unwrap(
		draftApi.PATCH('/v1/projects/{project_id}/deploy-settings', {
			params: { path: { project_id: projectId } },
			body
		})
	);
}

/** The linked repository, or `null` when there is none (the API answers 404). */
export const repositoryQuery = (projectId: string) =>
	queryOptions({
		queryKey: deployKeys.repository(projectId),
		queryFn: async (): Promise<RepositoryLink | null> => {
			try {
				return await unwrap(
					draftApi.GET('/v1/projects/{project_id}/repository', {
						params: { path: { project_id: projectId } }
					})
				);
			} catch (error) {
				if (hasCode(error, 'not_found')) return null;
				throw error;
			}
		}
	});

export function linkRepository(projectId: string, body: LinkRepository): Promise<RepositoryLink> {
	return unwrap(
		draftApi.PUT('/v1/projects/{project_id}/repository', {
			params: { path: { project_id: projectId } },
			body
		})
	);
}

export async function unlinkRepository(projectId: string): Promise<void> {
	await unwrap(
		draftApi.DELETE('/v1/projects/{project_id}/repository', {
			params: { path: { project_id: projectId } }
		})
	);
}

export type Installations =
	/** The instance has no GitHub App yet (409): an operator registers one first. */
	{ configured: false } | { configured: true; data: GithubInstallation[]; installUrl: string };

export const installationsQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: deployKeys.installations(workspaceId),
		queryFn: async (): Promise<Installations> => {
			try {
				const list = await unwrap(
					draftApi.GET('/v1/workspaces/{workspace_id}/github/installations', {
						params: { path: { workspace_id: workspaceId } }
					})
				);
				return { configured: true, data: list.data, installUrl: list.install_url };
			} catch (error) {
				// `conflict` is what a server older than the code answered.
				if (hasCode(error, 'github_not_configured', 'conflict')) return { configured: false };
				throw error;
			}
		}
	});

export const repositoriesQuery = (workspaceId: string, installationId: number, q: string) =>
	infiniteQueryOptions({
		queryKey: deployKeys.repositories(workspaceId, installationId, q),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET(
					'/v1/workspaces/{workspace_id}/github/installations/{installation_id}/repositories',
					{
						params: {
							path: { workspace_id: workspaceId, installation_id: installationId },
							query: { limit: 30, ...(q ? { q } : {}), ...(pageParam ? { cursor: pageParam } : {}) }
						}
					}
				)
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

/**
 * After GitHub sent the person back with the installation and the one-time state. The API reads
 * the workspace from the signed state, so the browser does not have to remember it.
 */
export function linkInstallation(
	installationId: number,
	state: string
): Promise<GithubInstallation> {
	return unwrap(
		draftApi.POST('/v1/github/installations', {
			body: { installation_id: installationId, state }
		})
	);
}

/** `owner/name`, the only form the API takes. */
export const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export const registriesQuery = (projectId: string) =>
	queryOptions({
		queryKey: deployKeys.registries(projectId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/projects/{project_id}/registry-credentials', {
						params: { path: { project_id: projectId } }
					})
				)
			).data
	});

/** The password is write-only: it is sent once and never read back. */
export async function setRegistryCredential(
	projectId: string,
	host: string,
	username: string,
	password: string
): Promise<void> {
	await unwrap(
		draftApi.PUT('/v1/projects/{project_id}/registry-credentials/{registry_host}', {
			params: { path: { project_id: projectId, registry_host: host } },
			body: { username, password }
		})
	);
}

export async function deleteRegistryCredential(projectId: string, host: string): Promise<void> {
	await unwrap(
		draftApi.DELETE('/v1/projects/{project_id}/registry-credentials/{registry_host}', {
			params: { path: { project_id: projectId, registry_host: host } }
		})
	);
}

const REGISTRY_HOST =
	/^(?=.{1,253}$)(localhost|([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})(:\d{1,5})?$/;

/**
 * The registry's host from what people paste: `https://GHCR.io/acme/web:1` is `ghcr.io`.
 * `undefined` when it is not a host (optionally with a port).
 */
export function registryHost(input: string): string | undefined {
	const host = input
		.trim()
		.toLowerCase()
		.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
		.replace(/\/.*$/, '');
	if (!REGISTRY_HOST.test(host)) return undefined;
	const port = host.includes(':') ? Number(host.slice(host.indexOf(':') + 1)) : 443;
	return port >= 1 && port <= 65535 ? host : undefined;
}
