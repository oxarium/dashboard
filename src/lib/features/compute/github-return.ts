// Installing the GitHub App leaves the dashboard and comes back on one fixed address
// (`/github/setup`), whatever workspace started it. What to return to is kept in this tab only.
const KEY = 'oxarium-github-return';

export type GithubReturn = { workspaceId: string; path: string };

export function rememberGithubReturn(value: GithubReturn): void {
	try {
		sessionStorage.setItem(KEY, JSON.stringify(value));
	} catch {
		// Storage is unavailable: the setup page says to start again.
	}
}

/** Reads and forgets it: an installation is linked once. */
export function takeGithubReturn(): GithubReturn | null {
	try {
		const raw = sessionStorage.getItem(KEY);
		sessionStorage.removeItem(KEY);
		const value: unknown = raw ? JSON.parse(raw) : null;
		if (typeof value !== 'object' || value === null) return null;
		const { workspaceId, path } = value as Record<string, unknown>;
		// Only a path of this app: never follow a stored absolute or protocol-relative URL.
		if (typeof workspaceId !== 'string' || typeof path !== 'string') return null;
		if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return null;
		return { workspaceId, path };
	} catch {
		return null;
	}
}

/** Where "Install the GitHub App" may lead: GitHub itself, or this origin (the mock). */
export function safeInstallUrl(url: string, origin: string): string | null {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	if (parsed.protocol === 'https:' && parsed.hostname === 'github.com') return parsed.href;
	return parsed.origin === origin ? parsed.href : null;
}
