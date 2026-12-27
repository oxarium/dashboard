import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { AREAS, INSTALLED_AREAS, details, open } from './screens';

/**
 * On a phone a list still says what it lists: no text is cut to a few letters or folded into a
 * column of one word a line, and what a row can do stands inside its card.
 */
const DIR = process.env.SHOTS;
if (DIR) mkdirSync(DIR, { recursive: true });

async function tight(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const say = (el: Element) =>
			`"${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)}"`;
		const shown = (el: Element) => {
			const box = el.getBoundingClientRect();
			return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
		};
		const out: string[] = [];
		const main = document.querySelector('main')!;
		for (const el of main.querySelectorAll<HTMLElement>('*')) {
			if (el.closest('.sr-only, svg, pre, [aria-hidden="true"]') || !shown(el)) continue;
			if ((el.textContent ?? '').trim() === '') continue;
			const style = getComputedStyle(el);
			if (
				style.textOverflow === 'ellipsis' &&
				el.clientWidth < 72 &&
				el.scrollWidth > el.clientWidth + 1
			)
				out.push(`cut to ${el.clientWidth} px: ${say(el)}`);
			const own = [...el.childNodes].some(
				(node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim().length > 12
			);
			if (!own) continue;
			const range = document.createRange();
			range.selectNodeContents(el);
			const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
			const width = Math.round(el.getBoundingClientRect().width);
			if (lines >= 4 && width < 120)
				out.push(`${lines} lines in a column of ${width} px: ${say(el)}`);
		}
		for (const table of main.querySelectorAll<HTMLElement>('table')) {
			const frame = table.parentElement!;
			if (!shown(table) || frame.scrollWidth <= frame.clientWidth + 1) continue;
			const edge = frame.getBoundingClientRect().right;
			const away = [
				...table.querySelectorAll<HTMLElement>('button, a[href], [role="switch"], input, select')
			].filter((el) => shown(el) && el.getBoundingClientRect().right > edge + 1);
			const first = away[0];
			// A wide table of numbers scrolls; what a row can do must not hide with it.
			if (first)
				out.push(
					`a table of ${frame.scrollWidth} px in ${frame.clientWidth} px, ${away.length} buttons or links outside, first ${first.getAttribute('aria-label') ?? say(first)}`
				);
		}
		return [...new Set(out)];
	});
}

/** What only the hosted edition has: its operator is not on a phone. */
const HOSTED = ['/servers/analytics'];

let n = 0;
const PER_TEST = 8;
for (const [area, screens, server] of [...AREAS, ...INSTALLED_AREAS.slice(0, 2)]) {
	const parts = Math.ceil(screens({ workspace: '', project: '' }).length / PER_TEST);
	for (let part = 0; part < parts; part++) {
		test(`lists stay readable on a phone in: ${area} screens, part ${part + 1} of ${parts}`, async ({
			page
		}) => {
			test.setTimeout(240_000);
			const at = await open(page, 'light', 'id', server);
			const paths = screens(at)
				.slice(part * PER_TEST, (part + 1) * PER_TEST)
				.filter((path) => !HOSTED.includes(path));
			if (server === 'demo' && area === 'server' && part === 0)
				paths.push(...(await details(page, at)));
			const found: string[] = [];
			for (const path of paths) {
				await page.setViewportSize({ width: 390, height: 844 });
				await page.goto(path);
				await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
				await page.waitForLoadState('networkidle');
				await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
				for (const line of await tight(page)) found.push(`${path}: ${line}`);
				if (!DIR) continue;
				const height = await page.evaluate(() => {
					const main = document.querySelector('main')!;
					return Math.ceil(main.scrollHeight + main.getBoundingClientRect().top + 16);
				});
				await page.setViewportSize({ width: 390, height: Math.min(4000, Math.max(844, height)) });
				await page.waitForTimeout(200);
				n += 1;
				const name = `${String(n).padStart(3, '0')}-${server}${path.replace(/[^a-z0-9]+/gi, '-')}`;
				await page.screenshot({ path: `${DIR}/${name.slice(0, 110)}.png` });
			}
			expect(found).toEqual([]);
		});
	}
}
