import { defineConfig, devices } from '@playwright/test';

/**
 * Integration tests against the real backend (no mock).
 *
 * `scripts/integration.sh` builds the dashboard, starts the backend in its own compose project
 * (fresh database, never the development stack) serving that build, and runs these tests:
 *   scripts/integration.sh
 *
 * `WALK=1` runs the walk through every screen instead (`screens.walk.ts`): it needs a fresh
 * database of its own, so the two never run in one go.
 */
export default defineConfig({
	testDir: 'e2e-integration',
	testMatch: process.env.WALK
		? '**/*.walk.ts'
		: process.env.FAILURES
			? '**/*.real.ts'
			: '**/*.integration.ts',
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: process.env.WALK ? 600_000 : 60_000,
	reporter: [['list']],
	use: {
		baseURL: process.env.DASHBOARD_URL ?? 'http://localhost:5180',
		locale: 'en-US',
		trace: 'retain-on-failure'
	},
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
});
