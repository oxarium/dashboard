import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
	AREAS,
	details,
	INSTALLED_AREAS,
	open,
	PROJECT,
	SERVERS,
	spilled,
	WORKSPACE
} from './screens';

// WCAG 2.2 AA, checked by axe on every screen in both themes and both languages' worth of
// labels (the rules are about names, roles, contrast and structure, not about wording).
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** One line per failing element: the rule, what is wrong, and where. */
async function violations(page: Page, path: string): Promise<string[]> {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
	// Lists and charts arrive after the heading.
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
	const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
	return result.violations.flatMap((violation) =>
		violation.nodes.map(
			(node) =>
				`${path}: ${violation.id}: ${node.target.join(' ')} — ${(node.failureSummary ?? '').split('\n').slice(1, 2).join(' ').trim()}`
		)
	);
}

// Each test scans a few screens, so a slow machine slows a test down instead of running the
// scan of a whole area past its time limit.
const PER_TEST = 4;
for (const [theme, locale] of [
	['light', 'en'],
	['dark', 'id']
] as const) {
	for (const [area, screens, server] of [...AREAS, ...INSTALLED_AREAS]) {
		const parts = Math.ceil(screens({ workspace: '', project: '' }).length / PER_TEST);
		for (let part = 0; part < parts; part++) {
			test(`a11y: ${area} screens, part ${part + 1} of ${parts} (${theme}, ${locale})`, async ({
				page
			}) => {
				test.setTimeout(120_000);
				const at = await open(page, theme, locale, server);
				const found: string[] = [];
				for (const path of screens(at).slice(part * PER_TEST, (part + 1) * PER_TEST))
					found.push(...(await violations(page, path)));
				expect(found).toEqual([]);
			});
		}
	}
	test(`a11y: the page of one thing (${theme}, ${locale})`, async ({ page }) => {
		test.setTimeout(120_000);
		const found: string[] = [];
		for (const path of await details(page, await open(page, theme, locale)))
			found.push(...(await violations(page, path)));
		expect(found).toEqual([]);
	});
}

test('a11y: sign-in, and dialogs that open over a page', async ({ page }) => {
	test.setTimeout(120_000);
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
	// As every screen is scanned (open()): without motion, so a dialog is measured as it stands,
	// not halfway through its fade, when its colours are still mixed with the page's.
	await page.emulateMedia({ reducedMotion: 'reduce' });
	// The palette's result list scrolls with the arrow keys from its input (the options are
	// reached through aria-activedescendant), which axe's scrollable-region rule cannot see.
	const scan = async (label: string, skip: string[] = []) => {
		const result = await new AxeBuilder({ page }).withTags(TAGS).disableRules(skip).analyze();
		return result.violations.flatMap((violation) =>
			violation.nodes.map((node) => `${label}: ${violation.id}: ${node.target.join(' ')}`)
		);
	};
	const found: string[] = [];
	await page.goto('/login?mock=empty');
	await expect(page.locator('h1').first()).toBeVisible();
	found.push(...(await scan('login')));

	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/[^/]+$/);
	const workspace = new URL(page.url()).pathname;
	// The command palette.
	await page.keyboard.press('Control+k');
	await expect(page.getByRole('dialog')).toBeVisible();
	found.push(...(await scan('palette', ['scrollable-region-focusable'])));
	await page.keyboard.press('Escape');
	// A form in a dialog.
	await page.goto(`${workspace}/ledgers`);
	await page.getByRole('button', { name: 'New ledger' }).click();
	await expect(page.getByRole('dialog', { name: 'New ledger' })).toBeVisible();
	found.push(...(await scan('new ledger')));
	await page.keyboard.press('Escape');
	// A sheet.
	await page.goto(`${workspace}/tokens`);
	await page.getByRole('button', { name: 'Create token' }).first().click();
	await expect(page.getByRole('dialog')).toBeVisible();
	found.push(...(await scan('create token')));

	expect(found).toEqual([]);
});

// WCAG 1.4.10 Reflow: at 320 CSS px (1280 px at 400 % zoom) the page itself never scrolls
// sideways; tables and code scroll inside their own region, and no cell writes over the next.
test('a11y: every screen reflows at 320 px', async ({ page }) => {
	test.setTimeout(180_000);
	const { workspace, project } = await open(page, 'light', 'id');
	const one = await details(page, { workspace, project });
	await page.setViewportSize({ width: 320, height: 640 });
	const wide: string[] = [];
	for (const path of [...WORKSPACE(workspace), ...PROJECT(project), ...SERVERS, ...one]) {
		await page.goto(path);
		await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
		await page.waitForLoadState('networkidle');
		const overflow = await page.evaluate(() => {
			const main = document.querySelector('main')!;
			return Math.max(
				document.documentElement.scrollWidth - window.innerWidth,
				main.scrollWidth - main.clientWidth
			);
		});
		if (overflow > 1) wide.push(`${path}: ${overflow}px wider than the screen`);
		for (const cell of await spilled(page)) wide.push(`${path}: a cell too narrow, ${cell}`);
	}
	expect(wide).toEqual([]);
});
