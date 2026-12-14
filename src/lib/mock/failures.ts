/**
 * Answers a request the way the backend does when it cannot serve it, so every screen can be seen
 * failing. The bodies and headers are the backend's own (backend/src/error.rs): a problem
 * document with `code`, `detail` and `request_id`, `Retry-After` where the backend sends one.
 *
 * `sessionStorage['oxarium-mock-fail']` picks the failure, read on every request:
 * `offline`, `500`, `503`, `429`, `409`, `403`, `404`, `401`.
 * `sessionStorage['oxarium-mock-fail-scope']` picks what fails: `page` (the default: everything
 * but what the shell itself asks, so the page's own data fails), `all`, `writes` (changes only,
 * so a filled form meets the failure when it is sent), or `me` (only the question "who is signed
 * in", so the app is reached but no page can open).
 */
export const FAIL_KEY = 'oxarium-mock-fail';
export const FAIL_SCOPE_KEY = 'oxarium-mock-fail-scope';

type Answer = { status: number; title: string; code: string; detail?: string; retryAfter?: string };

/** What the shell asks before any page: who, where, and what this server has. */
const SHELL =
	/^\/v1\/(meta|me)$|^\/v1\/workspaces\/[^/]+\/projects$|^\/v1\/projects\/[^/]+(\/environments)?$/;

/** `409 *_not_ready` is said by the part that is not ready. */
function notReady(path: string): Answer {
	const [code, detail] = /\/billing\b/.test(path)
		? ['billing_not_ready', 'The workspace database is being prepared; retry shortly.']
		: /\/auth\b|\/users\b/.test(path)
			? ['auth_not_ready', 'End-user sign-in is not set up on this server.']
			: /\/(services|deployments|domains|compute)\b/.test(path)
				? ['compute_not_ready', 'Compute is not set up on this server.']
				: ['database_not_ready', 'The workspace database is being prepared; retry shortly.'];
	// The parts that are being prepared name a wait; the parts that are not set up do not.
	const preparing = code === 'database_not_ready' || code === 'billing_not_ready';
	return {
		status: 409,
		title: 'Conflict',
		code,
		detail,
		...(preparing ? { retryAfter: '5' } : {})
	};
}

function answerFor(state: string, path: string): Answer | undefined {
	switch (state) {
		case '500':
			// `AppError::internal` says nothing but the code.
			return { status: 500, title: 'Internal Server Error', code: 'internal' };
		case '503':
			return {
				status: 503,
				title: 'Service Unavailable',
				code: 'overloaded',
				detail: 'The server is busy; retry after the delay in Retry-After.',
				retryAfter: '3'
			};
		case '429':
			return {
				status: 429,
				title: 'Too Many Requests',
				code: 'rate_limited',
				detail: 'Too many attempts, try again later.',
				retryAfter: sessionStorage.getItem('oxarium-mock-fail-wait') ?? '170'
			};
		case '409':
			return notReady(path);
		case '403':
			return {
				status: 403,
				title: 'Forbidden',
				code: 'forbidden',
				detail: 'You are not allowed to perform this action.'
			};
		case '404':
			return {
				status: 404,
				title: 'Not Found',
				code: 'not_found',
				detail: 'The resource does not exist.'
			};
		case '401':
			return {
				status: 401,
				title: 'Unauthorized',
				code: 'session_expired',
				detail: 'The session is invalid or has expired.'
			};
		default:
			return undefined;
	}
}

/** The failure this request meets, if one is switched on: a response, or a thrown network error. */
export function failureFor(request: Request, url: URL): Response | undefined {
	const state = sessionStorage.getItem(FAIL_KEY);
	if (!state) return undefined;
	const scope = sessionStorage.getItem(FAIL_SCOPE_KEY) ?? 'page';
	if (scope === 'writes' && request.method === 'GET') return undefined;
	if (scope === 'me' && url.pathname !== '/v1/me') return undefined;
	if (scope === 'page' && request.method === 'GET' && SHELL.test(url.pathname)) return undefined;
	// Signing in again must work while everything else says the session ended.
	if (state === '401' && url.pathname.startsWith('/v1/auth/')) return undefined;
	// What `fetch` throws when there is no network.
	if (state === 'offline') throw new TypeError('Failed to fetch');
	const answer = answerFor(state, url.pathname);
	if (!answer) return undefined;
	const requestId = crypto.randomUUID().replace(/-/g, '');
	return new Response(
		JSON.stringify({
			type: 'about:blank',
			title: answer.title,
			status: answer.status,
			...(answer.detail ? { detail: answer.detail } : {}),
			code: answer.code,
			request_id: requestId
		}),
		{
			status: answer.status,
			headers: {
				'content-type': 'application/problem+json',
				'x-request-id': requestId,
				'cache-control': 'no-store',
				...(answer.retryAfter ? { 'retry-after': answer.retryAfter } : {})
			}
		}
	);
}
