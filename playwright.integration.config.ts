import { defineConfig, devices } from '@playwright/test';

/**
 * Integration tests against the real backend (no mock).
 *
 * Start the backend (`../backend/scripts/dev-env.sh`) on a fresh database and the dashboard
 * (`npm run dev`, port 5180, proxies /v1 to :8480), then:
 *   SETUP_TOKEN=... npx playwright test -c playwright.integration.config.ts
 * `scripts/integration.sh` does all of this.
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
