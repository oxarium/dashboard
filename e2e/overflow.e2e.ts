import { expect, test, type Page } from '@playwright/test';
import { AREAS, INSTALLED_AREAS, open } from './screens';

/**
 * No row lets its content out: in Indonesian (about a third longer than English) and at the two
 * common laptop widths, nothing in a list row or table row is wider than its own box or reaches
 * past the row's right edge, where it would sit on the next cell or the row's menu.
 */
async function spills(page: Page, path: string): Promise<string[]> {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
	return measured(page, path);
}

/** The same for the page as it stands. */
async function measured(page: Page, path: string): Promise<string[]> {
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
	const found = await page.evaluate(() => {
		const out: string[] = [];
		const say = (el: Element) =>
			`<${el.tagName.toLowerCase()}> "${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)}"`;
		const rows = document.querySelectorAll('main .rows > .row, main tbody tr, main thead tr');
		for (const row of rows) {
			const edge = row.getBoundingClientRect();
			if (edge.width === 0) continue;
			for (const el of row.querySelectorAll('*')) {
				if (el.closest('.sr-only, svg') || !(el instanceof HTMLElement)) continue;
				const style = getComputedStyle(el);
				const box = el.getBoundingClientRect();
				if (style.display === 'inline' || box.width === 0 || style.visibility === 'hidden')
					continue;
				// Words wider than their own box, and not cut off or scrolled on purpose.
				const words = (el.textContent ?? '').trim() !== '';
				if (words && style.overflowX === 'visible' && el.scrollWidth > el.clientWidth + 1)
					out.push(`wider than its box by ${el.scrollWidth - el.clientWidth}px: ${say(el)}`);
				else if (words && box.right > edge.right + 1)
					out.push(`past the row's edge by ${Math.round(box.right - edge.right)}px: ${say(el)}`);
			}
		}
		return [...new Set(out)];
	});
	return found.map((line) => `${path}: ${line}`);
}

const PER_TEST = 6;
for (const width of [1280, 1440]) {
	for (const [area, screens, server] of [...AREAS, ...INSTALLED_AREAS]) {
		const parts = Math.ceil(screens({ workspace: '', project: '' }).length / PER_TEST);
		for (let part = 0; part < parts; part++) {
			test(`rows keep their content in: ${area} screens, part ${part + 1} of ${parts} (id, ${width})`, async ({
				page
			}) => {
				test.setTimeout(120_000);
				await page.setViewportSize({ width, height: 900 });
				const at = await open(page, 'light', 'id', server);
				const found: string[] = [];
				for (const path of screens(at).slice(part * PER_TEST, (part + 1) * PER_TEST))
					found.push(...(await spills(page, path)));
				expect(found).toEqual([]);
			});
		}
	}
}

// What is selected stands beside its list: the list gives it the room, and stays whole.
for (const width of [1280, 1440, 1680]) {
	test(`rows keep their content in beside the panel (id, ${width})`, async ({ page }) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width, height: 900 });
		const { workspace, project } = await open(page, 'light', 'id');
		const found: string[] = [];
		for (const path of [
			project,
			`${workspace}/alerts`,
			`${workspace}/alerts/channels`,
			`${project}/env/production/compute/deployments`,
			`${project}/billing/payments`
		]) {
			await page.goto(path);
			// A row that opens beside its list: others lead to another page.
			const row = page.locator('main [data-row][href*="open="]:visible').last();
			await expect(row, path).toBeVisible();
			await row.click();
			const panel = page.locator('.inspector');
			await expect(panel, path).toBeVisible();
			await expect(async () => {
				const list = await page.locator('.shell-body').boundingBox();
				const beside = await panel.boundingBox();
				expect(Math.round((list?.x ?? 0) + (list?.width ?? width)), path).toBeLessThanOrEqual(
					Math.round(beside?.x ?? 0)
				);
			}).toPass({ timeout: 5_000 });
			found.push(...(await measured(page, path)));
		}
		expect(found).toEqual([]);
	});
}
