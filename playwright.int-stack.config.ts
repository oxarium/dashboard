import { defineConfig, devices } from '@playwright/test';

/**
 * Tests against a running int stack of ../node (real control plane, nodes, edge), for what needs
 * the data plane: end-user sign-in through the edge. Run with scripts/int-stack-e2e.sh.
 *
 * `WALK=1` runs the walk through the dashboard on that stack instead (`live.walk.ts`); the stack
 * then serves the dashboard's build (`e2e-int-stack/compose.dashboard.yaml`).
 */
const authHosts =
	process.env.AUTH_DOMAIN && process.env.AUTH_ADDRESS
		? `${process.env.AUTH_DOMAIN} ${process.env.AUTH_ADDRESS}`
		: '';

export default defineConfig({
	testDir: 'e2e-int-stack',
	testMatch: process.env.WALK ? '**/*.walk.ts' : '**/*.int.ts',
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: 60_000,
	reporter: [['list']],
	use: {
		locale: 'en-US',
		trace: 'retain-on-failure',
		...(process.env.WALK ? { baseURL: process.env.INT_API ?? 'http://127.0.0.1:8580' } : {})
	},
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
				// The sign-in hosts (`<workspace>.<AUTH_DOMAIN>`) are the edge's address.
				launchOptions: { args: authHosts ? [`--host-resolver-rules=MAP *.${authHosts}`] : [] }
			}
		}
	]
});
