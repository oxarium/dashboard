import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { paraglideOptions } from './paraglide.config.js';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv, type Plugin, type ProxyOptions } from 'vite';
import { defineConfig } from 'vitest/config';
import { cspDirectives } from './csp.config.js';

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

export default defineConfig(({ mode }) => {
	const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
	const mock = env.PUBLIC_API_MOCK === '1';
	const apiUrl = env.PUBLIC_API_URL ?? '';
	// Backend dev port. The proxy keeps cookies same-origin while developing.
	const apiTarget = env.API_PROXY_TARGET || 'http://localhost:8480';
	const proxy: Record<string, ProxyOptions> | undefined =
		mock || apiUrl
			? undefined
			: { '/v1': { target: apiTarget }, '/healthz': { target: apiTarget } };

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
					strict: true
				}),
				csp: { mode: 'hash', directives: cspDirectives({ apiUrl }) },
				// Checks for a new deployment; the next navigation then does a full page load.
				version: { pollInterval: 15 * 60_000 }
			}),
			paraglideVitePlugin(paraglideOptions)
		],
		server: { port: 5180, strictPort: true, proxy },
		preview: { port: 4180, strictPort: true, proxy },
		build: {
			target: 'es2022',
			sourcemap: process.env.ANALYZE === '1',
			reportCompressedSize: false
		},
		test: {
			expect: { requireAssertions: true },
			include: ['src/**/*.{test,spec}.{js,ts}'],
			environment: 'node'
		}
	};
});
