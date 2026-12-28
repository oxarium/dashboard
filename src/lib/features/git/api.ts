// A repository linked by its address (contract compute.md, "Any other Git"): the first build,
// the webhook's secret and the Git server's key. Linking itself is in features/compute/deploys-api.
import { draftApi, unwrap } from '#lib/api/client.js';
import { addErrorCopy } from '#lib/api/errors.js';
import { queryClient } from '#lib/api/query-client.js';
import { keys } from '#lib/api/keys.js';
import { computeKeys } from '#lib/features/compute/api.js';
import {
	createDeployment,
	type ChosenFile,
	type CreatedDeployment
} from '#lib/features/compute/definitions-api.js';
import type { LinkRepository, RepositoryLink } from '#lib/features/compute/deploys-api.js';
import { ADDRESS_PROBLEM } from './words';

export type GitLink = NonNullable<RepositoryLink['git']>;
export type GitAuth = GitLink['auth'];

/** Makes a new secret for the link's webhook, shown this once. The one before it ends. */
export function newWebhookSecret(projectId: string): Promise<{ url: string; secret: string }> {
	return unwrap(
		draftApi.POST('/v1/projects/{project_id}/repository/webhook-secret', {
			params: { path: { project_id: projectId } }
		})
	);
}

/** The next build learns the server's key anew. */
export async function forgetHostKey(projectId: string): Promise<void> {
	await unwrap(
		draftApi.DELETE('/v1/projects/{project_id}/repository/host-key', {
			params: { path: { project_id: projectId } }
		})
	);
}

/** The body that opens the same repository in another way. */
export const reopened = (
	link: RepositoryLink & { git: GitLink },
	auth: GitAuth
): LinkRepository => ({
	provider: 'git',
	url: link.git.url,
	auth,
	production_branch: link.production_branch,
	previews: link.previews
});

/**
 * Builds the head of a branch, or of the production branch, and puts it into the environment.
 * `apps`: the ones that run, where the repository holds several. `file`: the compose file in it
 * that says what runs.
 */
export async function deployRepository(
	projectId: string,
	environmentId: string,
	branch?: string | null,
	{ apps = [], file }: { apps?: string[]; file?: ChosenFile | undefined } = {}
): Promise<CreatedDeployment> {
	const deployment = await createDeployment(
		environmentId,
		{ type: 'git', ...(branch ? { branch } : {}), ...file },
		apps.length > 0 ? { apps } : {}
	);
	await Promise.all([
		queryClient.invalidateQueries({ queryKey: computeKeys.all(environmentId) }),
		queryClient.invalidateQueries({ queryKey: keys.projectSummaries(projectId) })
	]);
	return deployment;
}

addErrorCopy(
	{},
	{
		credentials_in_url: ADDRESS_PROBLEM.credentials_in_url,
		ssh_address_required: ADDRESS_PROBLEM.ssh_address_required
	}
);
