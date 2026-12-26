// Development-only mock of the API contract. Loaded through a dynamic import guarded by the
// build-time constant PUBLIC_API_MOCK, so production builds contain none of this code.
// `scripts/postbuild.mjs` fails a production build if this marker string shows up in the output.
import { APP_CODE, APP_STATE } from './compute';
import { isCheckoutUrl, oauthReturn, payCheckout } from './cloud';
import { cloudDb, demoDb, emptyDb, loadDb, saveDb, type MockDb } from './db';
import { installedDb } from './installed';
import { failureFor } from './failures';
import { setNodeState } from './fleet';
import { handle } from './handlers';
import { setEdition } from './hosts';
import { mockWebSocket } from './terminal';

declare global {
	interface Window {
		/** Development hooks of the mock (never in production builds). */
		oxariumMock?: { node: (hostname: string, state: 'down' | 'suspect' | 'up') => boolean };
	}
}

export const MOCK_MARKER = '__OXARIUM_API_MOCK__';

let db: MockDb;
let installed = false;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Replaces `fetch` for API paths. `?mock=demo` loads a populated workspace (signed in as the owner,
 * rani@example.com / password1234); `?mock=reset` starts empty (setup token: mock-setup-token);
 * `?mock=cloud` is the hosted edition with the same people, signed out (see ./cloud);
 * `?mock=demo-cloud` is the demo as the hosted edition's operator sees it (admin console, plans);
 * `?mock=installed` is the released self-hosted server right after its install (see ./installed).
 * Returns the URL without the `mock` parameter when one was consumed.
 */
export function installMock(apiBase: string, location: URL): URL | null {
	let cleaned: URL | null = null;
	const preset = location.searchParams.get('mock');
	if (!installed) {
		// The hosts go into the seed's records: the edition decides them first.
		const saved = preset ? null : loadDb();
		setEdition(
			preset === 'demo-cloud' ||
				preset === 'cloud' ||
				(saved !== null && (saved.cloud !== undefined || saved.hosted === true))
		);
		db =
			preset === 'demo'
				? demoDb()
				: preset === 'demo-cloud'
					? { ...demoDb(), hosted: true }
					: preset === 'cloud'
						? cloudDb()
						: preset === 'reset'
							? emptyDb()
							: preset === 'installed'
								? installedDb()
								: (saved ?? loadDb());
		// The released server's analytics: the overview and realtime (./analytics-v2).
		if (preset === 'installed') sessionStorage.setItem('oxarium-mock-analytics-v2', 'embedded');
		saveDb(db);
	}
	if (preset) {
		cleaned = new URL(location);
		cleaned.searchParams.delete('mock');
	}
	if (installed) return cleaned;
	installed = true;

	const realFetch = globalThis.fetch.bind(globalThis);
	const base = apiBase || window.location.origin;
	const latency = Number(sessionStorage.getItem('oxarium-mock-latency') ?? '') || 0;

	globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init);
		const url = new URL(request.url);
		const isApi =
			url.origin === new URL(base).origin &&
			(url.pathname.startsWith('/v1/') ||
				url.pathname === '/healthz' ||
				url.pathname === '/readyz');
		if (!isApi) return realFetch(input, init);
		// Feels like a network without slowing tests down: 60-180 ms unless overridden.
		await sleep(latency || 60 + Math.random() * 120);
		const failure = failureFor(request, url);
		if (failure) return failure;
		const response = await handle(db, request, url);
		saveDb(db);
		return response;
	};
	globalThis.WebSocket = mockWebSocket(globalThis.WebSocket, () => db);
	// The one real form post of the dashboard (registering the GitHub App) cannot be answered by a
	// replaced `fetch`. Stand in for the API's hand-off page and for GitHub: send the operator
	// back as GitHub does, with a code and the state.
	document.addEventListener(
		'submit',
		(event) => {
			const form = event.target;
			if (!(form instanceof HTMLFormElement)) return;
			if (new URL(form.action).pathname !== '/v1/admin/github/app/manifest') return;
			event.preventDefault();
			const back = new URLSearchParams({ code: APP_CODE, state: APP_STATE });
			window.location.assign(`/servers/github?${back.toString()}`);
		},
		true
	);
	// The pages outside the console that a link leads to: GitHub's and Google's consent, and the
	// checkout. A press lands where the real page sends the browser back to.
	document.addEventListener(
		'click',
		(event) => {
			const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
			if (!(link instanceof HTMLAnchorElement)) return;
			const url = new URL(link.href);
			const oauth = /^\/v1\/auth\/oauth\/([^/]+)\/start$/.exec(url.pathname);
			const next = oauth
				? oauthReturn(db, oauth[1], url.searchParams.get('return_to'))
				: isCheckoutUrl(link.href)
					? payCheckout(db, link.href)
					: null;
			if (next === null) return;
			event.preventDefault();
			saveDb(db);
			window.location.assign(next);
		},
		true
	);
	// Simulate a server going silent or coming back: oxariumMock.node('compute-2', 'down').
	window.oxariumMock = {
		node(hostname, state) {
			const ok = setNodeState(db, hostname, state);
			saveDb(db);
			return ok;
		}
	};
	console.info(`[mock] ${MOCK_MARKER} active. API calls are served in the browser.`);
	return cleaned;
}
