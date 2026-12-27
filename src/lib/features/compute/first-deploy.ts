import { PUBLIC_API_URL } from '$app/env/public';

/** The newest command line, as its own page says it. */
const INSTALL =
	'curl -fsSL https://github.com/oxarium/cli/releases/latest/download/install.sh | sh';

/** The API's origin: the CLI puts `/v1/…` after the address itself. */
export const apiOrigin = () => (PUBLIC_API_URL || location.origin).replace(/\/+$/, '');

/** Signing in from a computer: the token is asked for with hidden input, never in the line. */
export const loginLine = () => `oxa login --api-url ${apiOrigin()}`;

/** The three lines that take a folder on somebody's computer to a first deployment. */
export function firstDeployLines(projectRef: string, environment: string) {
	return {
		install: INSTALL,
		login: loginLine(),
		deploy: `oxa link ${projectRef} && oxa deploy --env ${environment}`
	};
}
