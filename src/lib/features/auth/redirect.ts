const PROBE_ORIGIN = 'http://next.invalid';
/** Pages that must never be the target of a post-login redirect (they would loop). */
const BLOCKED = ['/login', '/setup'];

/**
 * Validates a `next` redirect target. Only same-origin, root-relative paths are allowed:
 * no scheme, no protocol-relative `//host`, no backslashes, no control characters
 * (browsers strip tabs/newlines, turning `/\t/evil.com` into `//evil.com`).
 * Returns the normalized path or `fallback`.
 */
export function safeNext(raw: string | null | undefined, fallback = '/'): string {
	if (!raw || raw.length > 2048) return fallback;
	if (!raw.startsWith('/') || raw.startsWith('//')) return fallback;
	// eslint-disable-next-line no-control-regex
	if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback;

	let url: URL;
	try {
		url = new URL(raw, PROBE_ORIGIN);
	} catch {
		return fallback;
	}
	if (url.origin !== PROBE_ORIGIN) return fallback;

	const path = url.pathname + url.search + url.hash;
	// Dot segments can normalize into `//host`; re-check the final form.
	if (!path.startsWith('/') || path.startsWith('//')) return fallback;
	if (BLOCKED.some((page) => url.pathname === page || url.pathname.startsWith(`${page}/`))) {
		return fallback;
	}
	return path;
}

/** Builds `/login?next=...` for the current location (used when a session ends). */
export function loginPathFor(location: { pathname: string; search: string; hash: string }): string {
	const current = location.pathname + location.search + location.hash;
	const next = safeNext(current, '');
	return next && next !== '/' ? `/login?next=${encodeURIComponent(next)}` : '/login';
}
