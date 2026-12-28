import { expect, type Page } from '@playwright/test';

/**
 * The demo as the hosted edition's operator sees it (admin console, plans, adding servers). Its
 * home is the list of workspaces, so this opens the demo's workspace directly.
 */
export const DEMO_CLOUD = '/w/acme?mock=demo-cloud';

/**
 * Which server the screens run against: the demo (every screen filled), or a self-hosted server
 * as the released backend answers right after its install (`?mock=installed`: only the features
 * it sends, 404 or 501 for the calls it lacks, one owner, one empty project).
 */
export type Server = 'demo' | 'installed';

/**
 * Every screen of the demo data, for the tests that look at all of them (accessibility, rows
 * that must not overflow). A new screen goes here once and both see it.
 */
export async function open(
	page: Page,
	theme: 'light' | 'dark',
	locale: 'en' | 'id',
	server: Server = 'demo'
) {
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
	await page.goto(server === 'installed' ? '/?mock=installed' : DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/[^/]+$/);
	const workspace = new URL(page.url()).pathname;
	// The project with the most in it: services in two environments, users, payments; on an
	// installed server, its only one.
	const project = await page
		.locator('main ul[aria-labelledby="overview-projects"] a')
		.filter({ hasText: server === 'installed' ? 'First try' : 'Storefront' })
		.first()
		.getAttribute('href');
	expect(project).toBeTruthy();
	return { workspace, project: project! };
}

/**
 * Table cells whose words stand outside the box they belong to, written over the cell beside it.
 * A box that cuts its text (`truncate`) or scrolls is fine, and what a button is made of (its
 * reach goes past its edge) is the button's own.
 */
export async function spilled(page: Page): Promise<string[]> {
	return page.evaluate(() =>
		[...document.querySelectorAll('main td, main td *')]
			.filter((el) => el.clientWidth > 0 && getComputedStyle(el).overflowX === 'visible')
			.filter((el) => !el.closest('button'))
			.filter((el) => el.scrollWidth > el.clientWidth + 1)
			.map(
				(el) => `${el.scrollWidth} > ${el.clientWidth} px: ${el.textContent!.trim().slice(0, 40)}`
			)
	);
}

/** Where the first link of a page leads that `selector` finds. */
export async function firstLink(page: Page, path: string, selector: string): Promise<string> {
	await page.goto(path);
	const link = page.locator(selector).first();
	await expect(link, `${path}: ${selector}`).toBeVisible({ timeout: 15_000 });
	return (await link.getAttribute('href'))!;
}

/**
 * The pages of one thing (a server, a database, a user), whose addresses only their lists know:
 * what the first row of each leads to. The lists below cannot name them.
 */
export async function details(
	page: Page,
	{ workspace, project }: { workspace: string; project: string }
): Promise<string[]> {
	const found: string[] = [];
	for (const [list, under] of [
		['/servers/nodes', '/servers/nodes/'],
		['/servers/workloads', '/servers/workloads/'],
		['/servers/databases', '/servers/databases/'],
		[`${project}/auth`, `${project}/auth/users/`],
		[`${workspace}/users`, `${workspace}/users/`]
	])
		found.push(await firstLink(page, list, `main a[href^="${under}"]`));
	// An app from the store, with nine nights of backups.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-nights', '9'));
	await page.goto(`${workspace}/apps/uptime-kuma`);
	await page.locator('button[form="app-install"]').click();
	await expect(page.getByTestId('app-backed-up')).toBeVisible({ timeout: 20_000 });
	const app = new URL(page.url()).pathname;
	// Something from the catalogue that was added to the project.
	const services = `${project}/env/production/compute/services`;
	await page.goto(`${services}?add=redis`);
	await page.getByRole('dialog').locator('button[type="submit"]').click();
	await expect(page.getByTestId('addons')).toBeVisible();
	const addon = `${services}/redis`;
	return [...found, app, `${app}/backups`, `${workspace}/apps/redis`, addon, `${addon}/backups`];
}

export const WORKSPACE = (workspace: string) => [
	workspace,
	`${workspace}/projects`,
	`${workspace}/apps`,
	`${workspace}/apps/nextcloud`,
	`${workspace}/apps/compose`,
	`${workspace}/apps/database`,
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
	`${project}/env/production/compute/terminal`,
	`${project}/env/production/compute/sandboxes`,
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
	'/servers/installation',
	'/servers/status',
	'/servers/analytics'
];

type Area = [
	name: string,
	screens: (at: { workspace: string; project: string }) => string[],
	server: Server
];

/** The demo's areas, every screen filled. */
export const AREAS: Area[] = [
	['workspace and account', ({ workspace }) => WORKSPACE(workspace), 'demo'],
	['project', ({ project }) => PROJECT(project), 'demo'],
	['server', () => SERVERS, 'demo']
];

/**
 * The same areas on a server as it is right after its install, whose screens must hold with what
 * the released backend answers (surface, overflow, a11y run both). It has no preview environment.
 */
export const INSTALLED_AREAS: Area[] = AREAS.map(([name, screens]) => [
	`installed: ${name}`,
	(at) => screens(at).filter((path) => !path.includes('/env/preview/')),
	'installed'
]);
