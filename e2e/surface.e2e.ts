import { expect, test, type Page } from '@playwright/test';
import { AREAS, details, INSTALLED_AREAS, open } from './screens';

/**
 * Nothing is read on the paper: every table, list, form, filter control, chart
 * and notice sits on a card's surface. The test looks at what is painted under each one: the
 * nearest ancestor with a background of its own must not be the textured page. Every table
 * shows its pager, even on one page. And on a card, no text stands against its left edge (less
 * than 8 px from it) and no state dot hangs outside it, as the real-server check looks
 * (`layout()` in the one-server console run).
 */
async function onPaper(page: Page, path: string): Promise<string[]> {
	await page.goto(path);
	await page.waitForLoadState('networkidle').catch(() => {});
	await expect(page.locator('main')).toBeVisible();
	const found = await page.evaluate(() => {
		const CONTENT =
			'table, ul, ol, dl, form, input, select, textarea, [role=list], [role=table], [role=status], [role=alert], [role=combobox], svg[role=img], canvas';
		// The page's own head (title, tabs, its one action row) and anything floating over the
		// page bring their own rules.
		const SKIP =
			'header, nav, [role=tablist], [role=dialog], [role=alertdialog], [role=menu], [role=tooltip], [data-sonner-toaster], .sr-only, .headline, .bar';
		const say = (el: Element) =>
			`<${el.tagName.toLowerCase()}> "${(el.textContent ?? el.getAttribute('aria-label') ?? '')
				.trim()
				.replace(/\s+/g, ' ')
				.slice(0, 50)}"`;
		const painted = (el: Element) => {
			const style = getComputedStyle(el);
			const color = style.backgroundColor;
			const clear = color === 'transparent' || /rgba\(.*,\s*0\)$/.test(color);
			return !clear || style.backgroundImage !== 'none';
		};
		const main = document.querySelector('main')!;
		const out: string[] = [];
		for (const el of main.querySelectorAll(CONTENT)) {
			const box = el.getBoundingClientRect();
			if (box.width < 4 || box.height < 4) continue;
			if (el.closest(SKIP)) continue;
			if (getComputedStyle(el).visibility === 'hidden') continue;
			// A container of cards (a form of setting cards, a grid of tiles) is not itself read.
			if (el.querySelector('[data-card], [data-surface]')) continue;
			let under: Element | null = el;
			while (under && under !== document.body && !painted(under)) under = under.parentElement;
			// A form control paints itself: what counts is what is under it.
			if (under === el && el.matches('input, select, textarea, [role=combobox]')) {
				under = el.parentElement;
				while (under && under !== document.body && !painted(under)) under = under.parentElement;
			}
			if (!under || under === document.body) continue;
			const style = getComputedStyle(under);
			// The paper is the one surface with a texture (grain and fibres as background images).
			if (style.backgroundImage.includes('url(') && !under.closest('[data-card], [data-surface]'))
				out.push(say(el));
		}
		// Every table says where you are in it, even on one page (owner): its pager footer.
		for (const table of main.querySelectorAll('table')) {
			const box = table.getBoundingClientRect();
			if (box.width < 4 || box.height < 4 || table.closest(SKIP)) continue;
			// A chart's own table view is the chart, read another way.
			if (table.matches('[data-chart-table]')) continue;
			const container = table.closest('[data-slot=table-container], [data-pager]');
			if (!container?.querySelector('[data-slot=table-pager], [data-pager-footer]'))
				out.push(`no pager: ${say(table)}`);
		}
		const seen = (el: Element) => {
			const box = el.getBoundingClientRect();
			return box.width >= 4 && box.height >= 4 && getComputedStyle(el).visibility !== 'hidden';
		};
		for (const card of main.querySelectorAll('[data-card]')) {
			if (card.closest(SKIP) || !seen(card)) continue;
			const edge = card.getBoundingClientRect();
			// Text: its first line's own box, not its element's (padding keeps a text off the edge).
			const texts = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
			while (texts.nextNode()) {
				const text = texts.currentNode as Text;
				const el = text.parentElement;
				if (!el || !text.data.trim() || !seen(el)) continue;
				if (el.closest('.sr-only, svg') || el.closest('[data-card]') !== card) continue;
				const range = document.createRange();
				range.selectNodeContents(text);
				const { left, width } = range.getBoundingClientRect();
				if (width > 0 && left < edge.left + 8) out.push(`against the card's edge: ${say(el)}`);
			}
			// A row's state dot hangs in the row's padding, inside the card.
			for (const dot of card.querySelectorAll('.dot')) {
				if (dot.closest('[data-card]') !== card) continue;
				const box = dot.getBoundingClientRect();
				if (box.width === 0 || getComputedStyle(dot).visibility === 'hidden') continue;
				if (
					box.left < edge.left - 0.5 ||
					box.right > edge.right + 0.5 ||
					box.top < edge.top - 0.5 ||
					box.bottom > edge.bottom + 0.5
				)
					out.push(`dot outside its card: ${say(dot.parentElement ?? dot)}`);
			}
		}
		return [...new Set(out)];
	});
	return found.map((line) => `${path}: ${line}`);
}

const PER_TEST = 6;
for (const [area, screens, server] of [...AREAS, ...INSTALLED_AREAS]) {
	const parts = Math.ceil(screens({ workspace: '', project: '' }).length / PER_TEST);
	for (let part = 0; part < parts; part++) {
		test(`surface: nothing on the paper in ${area} screens, part ${part + 1} of ${parts}`, async ({
			page
		}) => {
			test.setTimeout(180_000);
			await page.setViewportSize({ width: 1440, height: 900 });
			const at = await open(page, 'light', 'en', server);
			const found: string[] = [];
			for (const path of screens(at).slice(part * PER_TEST, (part + 1) * PER_TEST))
				found.push(...(await onPaper(page, path)));
			expect(found).toEqual([]);
		});
	}
}

test('surface: nothing on the paper on the page of one thing', async ({ page }) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1440, height: 900 });
	const found: string[] = [];
	for (const path of await details(page, await open(page, 'light', 'en')))
		found.push(...(await onPaper(page, path)));
	expect(found).toEqual([]);
});
