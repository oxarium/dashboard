import { expect, type Page } from '@playwright/test';

/**
 * The demo as the hosted edition's operator sees it (admin console, plans, adding servers). Its
 * home is the list of workspaces, so this opens the demo's workspace directly.
 */
export const DEMO_CLOUD = '/w/acme?mock=demo-cloud';

/**
 * Every screen of the demo data, for the tests that look at all of them (accessibility, rows
 * that must not overflow). A new screen goes here once and both see it.
 */
export async function open(page: Page, theme: 'light' | 'dark', locale: 'en' | 'id') {
	await page.addInitScript(
		([theme, locale]) => {
			localStorage.setItem('theme', theme);
			localStorage.setItem('locale', locale);
			sessionStorage.setItem('oxarium-mock-latency', '0');
		},
		[theme, locale]
	);
	await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
	// The hosted edition as its operator sees it: every screen there is (a self-hosted install
	// has a subset: no plans, no admin console, no adding servers).
	await page.goto(DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/[^/]+$/);
	const workspace = new URL(page.url()).pathname;
	// The project with the most in it: services in two environments, users, payments.
	const project = await page
		.locator('main ul[aria-labelledby="overview-projects"] a')
		.filter({ hasText: 'Storefront' })
		.first()
		.getAttribute('href');
	expect(project).toBeTruthy();
	return { workspace, project: project! };
}

export const WORKSPACE = (workspace: string) => [
	workspace,
	`${workspace}/projects`,
	`${workspace}/members`,
	`${workspace}/tokens`,
	`${workspace}/approvals`,
	`${workspace}/audit`,
	`${workspace}/alerts`,
	`${workspace}/alerts/rules`,
	`${workspace}/alerts/channels`,
	`${workspace}/plan`,
	`${workspace}/usage`,
	`${workspace}/integrations`,
	`${workspace}/settings`,
	`${workspace}/sign-in`,
	`${workspace}/billing`,
	`${workspace}/ledgers`,
	`${workspace}/ledgers/credits`,
	`${workspace}/database`,
	`${workspace}/database/tables`,
	`${workspace}/database/sql`,
	`${workspace}/database/backups`,
	`${workspace}/database/settings`,
	'/account',
	'/account/security',
	'/account/sessions'
];
export const PROJECT = (project: string) => [
	project,
	`${project}/env/production`,
	`${project}/env/production/variables`,
	`${project}/env/production/compute`,
	`${project}/env/production/compute/services`,
	`${project}/env/production/compute/deployments`,
	`${project}/env/production/compute/domains`,
	`${project}/env/production/compute/logs`,
	// A free environment: its services sleep when idle, and their rows say so.
	`${project}/env/preview/compute`,
	`${project}/auth`,
	`${project}/auth/sign-up`,
	`${project}/auth/sign-in`,
	`${project}/auth/attributes`,
	`${project}/env/production/webhooks`,
	`${project}/billing`,
	`${project}/billing/payments`,
	`${project}/billing/subscriptions`,
	`${project}/billing/products`,
	`${project}/billing/webhooks`,
	`${project}/billing/provider`,
	`${project}/billing/settings`,
	`${project}/analytics`,
	`${project}/analytics/realtime`,
	`${project}/analytics/explore`,
	`${project}/analytics/funnels`,
	`${project}/analytics/retention`,
	`${project}/analytics/paths`,
	`${project}/analytics/sql`,
	`${project}/settings`,
	`${project}/imports`,
	`${project}/env/production/database`,
	`${project}/env/production/database/tables`,
	`${project}/env/production/database/sql`,
	`${project}/env/production/database/backups`,
	`${project}/env/production/database/settings`
];
export const SERVERS = [
	'/servers',
	'/servers/nodes',
	'/servers/add',
	'/servers/workloads',
	'/servers/operators',
	'/servers/github',
	'/servers/audit',
	'/servers/databases',
	'/servers/status',
	'/servers/analytics'
];

export const AREAS: [string, (at: { workspace: string; project: string }) => string[]][] = [
	['workspace and account', ({ workspace }) => WORKSPACE(workspace)],
	['project', ({ project }) => PROJECT(project)],
	['server', () => SERVERS]
];
