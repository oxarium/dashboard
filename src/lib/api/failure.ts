import { ApiError } from './errors';

/**
 * What a failed request asks of the reader. Each failure has one way forward, and the screens
 * offer exactly that one: try again, wait for the time the server named, sign in, go back to
 * where the thing was listed, or ask an owner.
 */
export type Way = 'retry' | 'wait' | 'sign_in' | 'back' | 'ask';
export type Failure = {
	way: Way;
	/** Nothing is broken: no connection, a busy or unready part, a role, something deleted. */
	calm: boolean;
	/** `wait` only: the seconds the server asked for (`Retry-After`). */
	waitS?: number;
};

const SIGNED_OUT = new Set(['unauthenticated', 'session_expired']);

export function failureOf(error: unknown): Failure {
	if (!(error instanceof ApiError)) return { way: 'retry', calm: false };
	const { status, code, problem, retryAfterS } = error;
	if (status === 401 && SIGNED_OUT.has(code)) return { way: 'sign_in', calm: true };
	const unready = status === 409 && (problem.endsWith('_not_ready') || code === 'database_busy');
	const notNow = status === 429 || status === 503 || unready;
	if (notNow && retryAfterS !== undefined) return { way: 'wait', calm: true, waitS: retryAfterS };
	if (notNow || code === 'network') return { way: 'retry', calm: true };
	if (status === 403 && code === 'forbidden') return { way: 'ask', calm: true };
	if (status === 404) return { way: 'back', calm: true };
	return { way: 'retry', calm: false };
}

/**
 * The address one step up: where the thing that is gone was listed. Steps that are not pages of
 * their own (`/w`, `/p`, `/env/<name>`) are passed over.
 */
export function parentPath(pathname: string): string | undefined {
	const parts = pathname.replace(/\/+$/, '').split('/');
	parts.pop();
	for (;;) {
		const last = parts.at(-1);
		if (last === 'w' || last === 'p' || last === 'env') parts.pop();
		else if (parts.at(-2) === 'env') parts.splice(-2);
		else break;
	}
	return parts.length > 1 ? parts.join('/') : undefined;
}

/**
 * Whether a read is worth one more silent try before the page says it failed: no answer at all
 * while the browser is online, or a 5xx that names no wait longer than a moment. Everything else
 * is said at once (a 4xx is final, and offline will not pass in a second).
 */
export function worthRetrying(failureCount: number, error: unknown, online = true): boolean {
	if (!(error instanceof ApiError) || failureCount >= 1) return false;
	if (error.code === 'network') return online;
	return error.status >= 500 && (error.retryAfterS ?? 0) <= RETRY_WITHIN_S;
}

const RETRY_WITHIN_S = 5;

/** How long that one silent try waits: what the server asked, else a second. */
export function retryDelayMs(error: unknown): number {
	const asked = error instanceof ApiError ? error.retryAfterS : undefined;
	return 1000 * Math.min(Math.max(asked ?? 1, 1), RETRY_WITHIN_S);
}
