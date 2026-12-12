import type { Environment } from '#lib/api/types.js';

/**
 * The environment a project was last looked at in. Pages that belong to the whole project
 * (overview, auth, billing…) have no environment in their URL; the switcher and the links to
 * compute, database and variables use this one. A UI preference, not sensitive.
 */
const STORAGE_KEY = 'oxarium-env';
const MAX_PROJECTS = 50;

function read(): Record<string, string> {
	try {
		const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
		return value && typeof value === 'object' ? (value as Record<string, string>) : {};
	} catch {
		return {};
	}
}

let remembered = $state<Record<string, string>>(read());

export function rememberEnvironment(projectId: string, name: string): void {
	if (remembered[projectId] === name) return;
	const entries = Object.entries({ ...remembered, [projectId]: name }).slice(-MAX_PROJECTS);
	remembered = Object.fromEntries(entries);
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(remembered));
	} catch {
		// Private mode: remembered for this tab only.
	}
}

/** URL first, then the remembered one, then production (the API lists it first). */
export function currentEnvironment(
	projectId: string | undefined,
	environments: Environment[],
	fromUrl: string | undefined
): Environment | undefined {
	if (!projectId) return undefined;
	const named = (name: string | undefined) =>
		name === undefined ? undefined : environments.find((e) => e.name === name);
	return (
		named(fromUrl) ??
		named(remembered[projectId]) ??
		environments.find((e) => e.kind === 'production') ??
		environments[0]
	);
}

/**
 * Where the switcher goes: the same section in the other environment when the page is about an
 * environment, otherwise nowhere (the choice is only remembered).
 */
export function environmentPath(pathname: string, from: string, target: string): string | null {
	const marker = `/env/${encodeURIComponent(from)}`;
	const at = pathname.indexOf(marker);
	if (at < 0) return null;
	const rest = pathname.slice(at + marker.length);
	if (rest !== '' && !rest.startsWith('/')) return null;
	return `${pathname.slice(0, at)}/env/${encodeURIComponent(target)}${rest}`;
}
