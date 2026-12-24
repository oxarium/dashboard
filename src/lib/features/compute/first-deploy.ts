import { PUBLIC_API_URL } from '$app/env/public';

/**
 * The command line of the same release as this console: its installer is pinned to that tag.
 * 0.1.0 and later say `releases/latest/download` instead.
 */
export const CLI_RELEASE = 'v0.1.0-rc.2';

/** The three lines that take a folder on somebody's computer to a first deployment. */
export function firstDeployLines(projectRef: string, environment: string) {
	// The CLI puts `/v1/…` after the address itself: the origin, not the API's path.
	const api = (PUBLIC_API_URL || location.origin).replace(/\/+$/, '');
	return {
		install: `curl -fsSL https://github.com/oxarium/cli/releases/download/${CLI_RELEASE}/install.sh | sh`,
		// The token is asked for with hidden input, never in the line.
		login: `oxa login --api-url ${api}`,
		deploy: `oxa link ${projectRef} && oxa deploy --env ${environment}`
	};
}
