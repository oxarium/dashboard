import { PUBLIC_API_URL } from '$app/env/public';

/**
 * The command line of the same release as this console: its installer is pinned to that tag.
 * 0.1.0 and later say `releases/latest/download` instead.
 */
export const CLI_RELEASE = 'v0.1.0-rc.3';

/** The API's origin: the CLI puts `/v1/…` after the address itself. */
export const apiOrigin = () => (PUBLIC_API_URL || location.origin).replace(/\/+$/, '');

/** Signing in from a computer: the token is asked for with hidden input, never in the line. */
export const loginLine = () => `oxa login --api-url ${apiOrigin()}`;

/** The three lines that take a folder on somebody's computer to a first deployment. */
export function firstDeployLines(projectRef: string, environment: string) {
	return {
		install: `curl -fsSL https://github.com/oxarium/cli/releases/download/${CLI_RELEASE}/install.sh | sh`,
		login: loginLine(),
		deploy: `oxa link ${projectRef} && oxa deploy --env ${environment}`
	};
}
