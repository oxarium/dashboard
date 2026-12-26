import { expect, test, type Page } from '@playwright/test';
import { AREAS, open } from './screens';

/**
 * Keyboard only, every screen: Tab walks the whole page, each stop shows where the focus is,
 * the focus is never lost on the way, and nothing asks for a tab order of its own.
 */
type Stop = { what: string; key: string; mark: boolean; seen: boolean };

async function tabStops(page: Page, path: string): Promise<string[]> {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeAttached({ timeout: 15_000 });
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
	const found: string[] = [];
	const ordered = await page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>('[tabindex]')]
			.filter((el) => el.tabIndex > 0)
			.map((el) => `<${el.tagName.toLowerCase()}> tabindex ${el.tabIndex}`)
	);
	for (const one of ordered) found.push(`${path}: its own place in the tab order: ${one}`);

	// How everything looks before the focus gets there: a stop must look different.
	await page.evaluate(() => {
		(document.activeElement as HTMLElement | null)?.blur();
		const look = (el: Element) => {
			const own = getComputedStyle(el);
			const before = getComputedStyle(el, '::before');
			const after = getComputedStyle(el, '::after');
			return [
				own.outlineStyle === 'none' ? '' : own.outlineWidth + own.outlineColor,
				own.boxShadow,
				own.textDecorationLine,
				own.backgroundColor,
				own.borderColor,
				before.backgroundColor,
				// A ring around the whole row is drawn by the link's ::after.
				after.boxShadow,
				after.outlineStyle === 'none' ? '' : after.outlineWidth
			].join('|');
		};
		const looks = new Map<Element, string>();
		for (const el of document.querySelectorAll('*')) looks.set(el, look(el));
		Object.assign(window, { __look: look, __looks: looks });
	});
	const seenBefore = new Set<string>();
	let lost = 0;
	for (let i = 0; i < 400; i++) {
		await page.keyboard.press('Tab');
		const stop = await page.evaluate((): Stop | null => {
			const el = document.activeElement;
			if (!(el instanceof HTMLElement) || el === document.body) return null;
			const { __look: look, __looks: looks } = window as unknown as {
				__look: (el: Element) => string;
				__looks: Map<Element, string>;
			};
			// The mark may be on the control, or on what draws it: its label, its row, its cell.
			const active = el.getAttribute('aria-activedescendant');
			const places = [
				el,
				el.closest('label'),
				el.closest('.row, [role="row"], li'),
				el.parentElement,
				// A grid keeps the focus and marks the cell it is on.
				active ? document.getElementById(active) : null
			];
			const changed = places.some((place) => {
				if (!place) return false;
				const before = looks.get(place);
				return before === undefined ? false : before !== look(place);
			});
			const own = getComputedStyle(el);
			const outlined = own.outlineStyle !== 'none' && parseFloat(own.outlineWidth) > 0;
			const box = el.getBoundingClientRect();
			const name = (el.getAttribute('aria-label') ?? el.textContent ?? '')
				.replace(/\s+/g, ' ')
				.trim()
				.slice(0, 40);
			const role = el.getAttribute('role');
			return {
				what: `<${el.tagName.toLowerCase()}${role ? ` role=${role}` : ''}> "${name}"`,
				key: String([...document.querySelectorAll('*')].indexOf(el)),
				mark: changed || outlined,
				seen: box.width > 0 && box.height > 0
			};
		});
		if (stop === null) {
			// Leaving the page for the browser's own controls ends the walk.
			lost++;
			if (lost > 1) break;
			continue;
		}
		if (seenBefore.has(stop.key)) break;
		seenBefore.add(stop.key);
		if (!stop.seen) found.push(`${path}: focus on something with no size: ${stop.what}`);
		else if (!stop.mark) found.push(`${path}: no visible focus on ${stop.what}`);
	}
	if (seenBefore.size < 3) found.push(`${path}: only ${seenBefore.size} stops for the Tab key`);
	return [...new Set(found)];
}

const PER_TEST = 5;
/** Only a server of one's own has this screen; the demo is the hosted edition. */
const OWN_SERVER = '/servers/installation';
for (const [area, all] of AREAS) {
	const screens: typeof all = (at) => all(at).filter((path) => path !== OWN_SERVER);
	const parts = Math.ceil(screens({ workspace: '', project: '' }).length / PER_TEST);
	for (let part = 0; part < parts; part++) {
		test(`keyboard: Tab walks ${area} screens, part ${part + 1} of ${parts}`, async ({ page }) => {
			test.setTimeout(180_000);
			const at = await open(page, 'light', 'en');
			const found: string[] = [];
			for (const path of screens(at).slice(part * PER_TEST, (part + 1) * PER_TEST))
				found.push(...(await tabStops(page, path)));
			expect(found).toEqual([]);
		});
	}
}

test('keyboard: Tab walks the installation of one’s own server', async ({ page }) => {
	await open(page, 'light', 'en', 'installed');
	expect(await tabStops(page, OWN_SERVER)).toEqual([]);
});

const details = (page: Page) => page.getByRole('complementary', { name: 'Details' });
const inDetails = (page: Page) =>
	page.evaluate(() => !!document.activeElement?.closest('aside.inspector'));

test('keyboard: a row opens its details, Tab steps in and back, Esc returns to the row', async ({
	page
}) => {
	const { workspace, project } = await open(page, 'light', 'en');
	for (const path of [
		project,
		`${workspace}/alerts`,
		`${workspace}/alerts/channels`,
		`${project}/env/production/compute/deployments`,
		`${project}/billing/payments`
	]) {
		await page.goto(path);
		// The last row on the page the pager shows.
		const row = page.locator('main [data-row][href*="open="]:visible').last();
		await expect(row, path).toBeVisible();
		await row.focus();
		await page.keyboard.press('Enter');
		await expect(details(page), path).toBeVisible();
		await expect(row, path).toBeFocused();
		// One Tab from the row, not one for every row after it.
		await page.keyboard.press('Tab');
		expect(await inDetails(page), path).toBe(true);
		await page.keyboard.press('Shift+Tab');
		await expect(row, path).toBeFocused();
		// Esc from inside the panel closes it and the focus is not lost.
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Escape');
		await expect(details(page), path).toHaveCount(0);
		await expect(row, path).toBeFocused();
	}
});

test('keyboard: Esc closes a dialog, a menu and the palette, and the focus returns', async ({
	page
}) => {
	const { project } = await open(page, 'light', 'en');
	await page.goto(`${project}/env/production/compute/services`);
	await expect(page.locator('main .rows > .row').first()).toBeVisible();

	const deploy = page.getByRole('button', { name: 'Deploy', exact: true });
	await deploy.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(deploy).toBeFocused();

	const actions = page.getByRole('button', { name: /^Actions: / }).first();
	await actions.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('menu')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
	await expect(actions).toBeFocused();

	await page.keyboard.press('Control+k');
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(actions).toBeFocused();
});
