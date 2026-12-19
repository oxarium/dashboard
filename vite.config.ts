import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { paraglideOptions } from './paraglide.config.js';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { loadEnv, type Plugin, type ProxyOptions } from 'vite';
import { defineConfig } from 'vitest/config';
import { cspDirectives } from './csp.config.js';
import { thirdPartyNotices } from './third-party.config.js';

const MOCK_ENTRY = '#lib/mock/index.js';
const MOCK_STUB = '\0oxarium-mock-disabled';

/**
 * Outside mock mode, the mock entry resolves to an empty stub. The import is already behind a
 * build-time constant; this also keeps the (unreachable) mock chunk out of the output entirely.
 */
function excludeMock(enabled: boolean): Plugin {
	return {
		name: 'oxarium:exclude-mock',
		enforce: 'pre',
		resolveId(id) {
			return !enabled && id === MOCK_ENTRY ? MOCK_STUB : null;
		},
		load(id) {
			return id === MOCK_STUB
				? 'export function installMock() { throw new Error("The API mock is not part of this build."); }'
				: null;
		}
	};
}

type ModuleGraph = { getModuleInfo(id: string): { importedIds: readonly string[] } | null };

/**
 * Paraglide compiles every message to its own module. Messages that the app shell uses are used by
 * many pages too, so automatic chunking splits them into dozens of tiny chunks, and the client
 * entry lists each of them for every route (the shell has a size budget: README, "Bundle size").
 * This group keeps the messages statically reachable from the root and (app) layouts in one chunk;
 * the shell loads them anyway. Messages have no side effects, so grouping changes no order. If the
 * layouts move, the group captures nothing and chunking is automatic again.
 */
function shellMessages() {
	const roots = [
		'src/routes/+layout.svelte',
		'src/routes/+layout.ts',
		'src/routes/(app)/+layout.svelte',
		'src/routes/(app)/+layout.ts',
		'src/hooks.client.ts'
	].map((file) => fileURLToPath(new URL(file, import.meta.url)));
	const reached = new WeakMap<ModuleGraph, Set<string>>();
	const shell = (graph: ModuleGraph) => {
		let seen = reached.get(graph);
		if (seen) return seen;
		seen = new Set();
		const queue = [...roots];
		for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
			if (seen.has(id)) continue;
			seen.add(id);
			queue.push(...(graph.getModuleInfo(id)?.importedIds ?? []));
		}
		reached.set(graph, seen);
		return seen;
	};
	return {
		test: (id: string) => id.includes('virtual:paraglide/') && id.includes('/messages/'),
		name: (id: string, graph: ModuleGraph) => (shell(graph).has(id) ? 'shell-messages' : null)
	};
}

export default defineConfig(({ mode }) => {
	const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
	const mock = env.PUBLIC_API_MOCK === '1';
	const apiUrl = env.PUBLIC_API_URL ?? '';
	// Backend dev port. The proxy keeps cookies same-origin while developing.
	const apiTarget = env.API_PROXY_TARGET || 'http://localhost:8480';
	const proxy: Record<string, ProxyOptions> | undefined =
		mock || apiUrl
			? undefined
			: {
					'/v1': { target: apiTarget },
					'/healthz': { target: apiTarget },
					// The page of an alert confirmation email (and its button's POST) is the backend's.
					'/alerts/confirm': { target: apiTarget }
				};

	return {
		plugins: [
			excludeMock(mock),
			tailwindcss(),
			sveltekit({
				adapter: adapter({
					// The mock build goes to its own folder so it can never be deployed by accident.
					pages: mock ? 'build-mock' : 'build',
					assets: mock ? 'build-mock' : 'build',
					fallback: 'index.html',
					// Writes `<file>.br` and `<file>.gz` next to every text file. The backend sends
					// those when the browser accepts them and never compresses by itself, so
					// without them a self-hosted dashboard goes over the wire at full size.
					precompress: true,
					strict: true
				}),
				csp: { mode: 'hash', directives: cspDirectives({ apiUrl }) },
				// Checks for a new deployment; the next navigation then does a full page load.
				version: { pollInterval: 15 * 60_000 }
			}),
			paraglideVitePlugin(paraglideOptions),
			thirdPartyNotices(fileURLToPath(new URL('.', import.meta.url)))
		],
		server: { port: 5180, strictPort: true, proxy },
		preview: { port: 4180, strictPort: true, proxy },
		build: {
			target: 'es2022',
			sourcemap: process.env.ANALYZE === '1',
			reportCompressedSize: false,
			rolldownOptions: { output: { codeSplitting: { groups: [shellMessages()] } } }
		},
		test: {
			expect: { requireAssertions: true },
			include: ['src/**/*.{test,spec}.{js,ts}'],
			environment: 'node'
		}
	};
});
