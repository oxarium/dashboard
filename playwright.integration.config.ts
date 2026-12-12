import { defineConfig, devices } from '@playwright/test';

/**
 * Integration tests against the real backend (no mock).
 *
 * `scripts/integration.sh` builds the dashboard, starts the backend in its own compose project
 * (fresh database, never the development stack) serving that build, and runs these tests:
 *   scripts/integration.sh
 */
export default defineConfig({
	testDir: 'e2e-integration',
	testMatch: '**/*.integration.ts',
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: 60_000,
	reporter: [['list']],
	use: {
		baseURL: process.env.DASHBOARD_URL ?? 'http://localhost:5180',
		locale: 'en-US',
		trace: 'retain-on-failure'
	},
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
});
