import { defineConfig, devices } from '@playwright/test';

/**
 * Tests against a running int stack of ../node (real control plane, nodes, edge), for what needs
 * the data plane: end-user sign-in through the edge. Run with scripts/int-stack-e2e.sh.
 */
const authHosts =
	process.env.AUTH_DOMAIN && process.env.AUTH_ADDRESS
		? `${process.env.AUTH_DOMAIN} ${process.env.AUTH_ADDRESS}`
		: '';

export default defineConfig({
	testDir: 'e2e-int-stack',
	testMatch: '**/*.int.ts',
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: 60_000,
	reporter: [['list']],
	use: { locale: 'en-US', trace: 'retain-on-failure' },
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
