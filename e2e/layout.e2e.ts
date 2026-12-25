import { expect, test, type Page } from '@playwright/test';
import { AREAS, open, spilled, type Server } from './screens';

/**
 * The shell's layout holds on every screen: the page scrolls inside its panel and the document
 * itself never does (a bare strip under the shell), and Today leaves no hole beside a card.
 * With SHOTS=<dir> the Today, database and settings screens are also saved for a look.
 */
const DIR = process.env.SHOTS;
// The pages are read as an owner in Jakarta reads them: times carry WIB, not UTC.
test.use({ timezoneId: 'Asia/Jakarta' });

async function settle(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
}

/** How far the document scrolls past the window (0 when only the page panel scrolls). */
async function documentOverflow(page: Page): Promise<number> {
	return page.evaluate(() => {
		const root = document.scrollingElement ?? document.documentElement;
		return Math.max(root.scrollHeight - root.clientHeight, root.scrollWidth - root.clientWidth);
	});
}

/** Grids in the page with fewer cards than columns: an empty column beside a card. */
async function holes(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const out: string[] = [];
		// `.page` is the frame (edge, content, edge), not a grid of cards.
		for (const el of document.querySelectorAll('main *:not(.page)')) {
			const style = getComputedStyle(el);
			if (style.display !== 'grid' || style.gridAutoFlow.startsWith('column')) continue;
			const columns = style.gridTemplateColumns.split(' ').filter(Boolean).length;
			if (columns < 2) continue;
			const items = [...el.children].filter((child) => {
				const box = child.getBoundingClientRect();
				return box.width > 0 && box.height > 0;
			});
			if (items.length > 0 && items.length < columns)
				out.push(
					`${items.length} of ${columns} columns filled: ${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)}`
				);
		}
		return out;
	});
}

/**
 * Blank paper beside a column: in a grid of two or more columns, how far the grid goes on below
 * a column's last card. More than 300 px reads as a page left half done. Items across the whole
 * grid are left out: they end every column alike.
 */
async function blankBeside(page: Page, limit = 300): Promise<string[]> {
	return page.evaluate((limit) => {
		const out: string[] = [];
		for (const el of document.querySelectorAll('main *:not(.page)')) {
			const style = getComputedStyle(el);
			if (style.display !== 'grid') continue;
			if (style.gridTemplateColumns.split(' ').filter(Boolean).length < 2) continue;
			const grid = el.getBoundingClientRect();
			const items = [...el.children]
				.map((child) => child.getBoundingClientRect())
				.filter((box) => box.width > 0 && box.height > 0 && box.width < grid.width * 0.9);
			const ends = new Map<number, number>();
			for (const box of items) {
				const x = Math.round(box.left);
				ends.set(x, Math.max(ends.get(x) ?? -Infinity, box.bottom));
			}
			if (ends.size < 2) continue;
			const bottom = Math.max(...ends.values());
			for (const [x, end] of ends)
				if (bottom - end > limit)
					out.push(
						`${Math.round(bottom - end)} px blank under the column at x ${x}: ${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 50)}`
					);
		}
		return out;
	}, limit);
}

/**
 * Half a page of paper: how long the cards go on, from the top down, without one that reaches
 * four fifths of the page's width. More than 300 px and the right half of the window is empty.
 */
async function blankHalf(page: Page, limit = 300): Promise<string[]> {
	return page.evaluate((limit) => {
		const main = document.querySelector('main')!.getBoundingClientRect();
		const cards = [...document.querySelectorAll('main [data-card], main .table-card')]
			.map((card) => card.getBoundingClientRect())
			.filter((box) => box.width > 0 && box.height > 0);
		if (cards.length === 0) return ['no card on the page'];
		const left = Math.min(...cards.map((box) => box.left));
		// The page keeps the same edge on both sides.
		const reach = left + (main.right - (left - main.left) - left) * 0.8;
		let from: number | null = null;
		const out: string[] = [];
		const bottom = Math.max(...cards.map((box) => box.bottom));
		for (let y = Math.min(...cards.map((box) => box.top)); y <= bottom; y += 10) {
			const here = cards.filter((box) => box.top <= y && box.bottom >= y);
			// Between two cards nothing starts or ends.
			if (here.length === 0) continue;
			if (Math.max(...here.map((box) => box.right)) >= reach) from = null;
			else if (from === null) from = y;
			else if (y - from > limit) {
				out.push(`empty to the right from ${Math.round(from)} px down`);
				break;
			}
		}
		return out;
	}, limit);
}

/**
 * How far the first card stands off the paper beside it, as drawn (fibres and grain included):
 * the contrast of the mean colour of a strip inside the card's padding and of one just left of it.
 */
async function cardOnPaper(page: Page): Promise<number> {
	const card = page.locator('main [data-card], main .table-card').first();
	await expect(card).toBeVisible();
	// The page is where it stays: its print has faded in, and what is measured by the window
	// (`dvh`) has followed it.
	await expect(page.locator('main .page-art')).toHaveClass(/settled/);
	await frames(page);
	const box = (await card.boundingBox())!;
	// The shot is the window only: from the card's top corner to its foot or the window's.
	const top = Math.max(box.y, 0) + 16;
	const height = Math.min(box.y + box.height, page.viewportSize()!.height) - 16 - top;
	expect(height, 'the card starts inside the window').toBeGreaterThan(8);
	const png = (await page.screenshot()).toString('base64');
	// Read the pixels on a blank page of its own: no policy of the console's applies there.
	const blank = await page.context().newPage();
	try {
		return await blank.evaluate(
			async ({ png, x, top, height }) => {
				const image = new Image();
				image.src = `data:image/png;base64,${png}`;
				await image.decode();
				const canvas = document.createElement('canvas');
				canvas.width = image.width;
				canvas.height = image.height;
				const g = canvas.getContext('2d')!;
				g.drawImage(image, 0, 0);
				const mean = (x: number) => {
					const { data } = g.getImageData(Math.round(x), Math.round(top), 10, Math.floor(height));
					const sum = [0, 0, 0];
					for (let i = 0; i < data.length; i += 4)
						for (let c = 0; c < 3; c++) sum[c] = (sum[c] ?? 0) + (data[i + c] ?? 0);
					const lin = sum.map((v) => {
						const c = v / (data.length / 4) / 255;
						return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
					});
					return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
				};
				const inside = mean(x + 3);
				const paper = mean(x - 14);
				const [hi, lo] = [inside, paper].sort((p, q) => q - p);
				return (hi! + 0.05) / (lo! + 0.05);
			},
			{ png, x: box.x, top, height }
		);
	} finally {
		await blank.close();
	}
}

/** The address of the first link on a page, waiting for the page to show one. */
async function firstLink(page: Page, path: string, selector: string): Promise<string> {
	await settle(page, path);
	const link = page.locator(selector).first();
	await expect(link, `${path}: ${selector}`).toBeVisible();
	return (await link.getAttribute('href'))!;
}

/** The page scrolls inside its panel, so a shot grows the window to the page's height first. */
/** Two frames: what the page measures by the window (`dvh`) follows it one later. */
async function frames(page: Page) {
	await page.evaluate(
		() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
	);
}

async function shot(page: Page, name: string) {
	if (!DIR) return;
	const size = page.viewportSize()!;
	const height = await page.evaluate(() => {
		const main = document.querySelector('main');
		return main ? main.scrollHeight + main.getBoundingClientRect().top + 16 : innerHeight;
	});
	await page.setViewportSize({
		width: size.width,
		height: Math.max(size.height, Math.ceil(height))
	});
	await page.waitForTimeout(400);
	await page.screenshot({ path: `${DIR}/${name}.png` });
	await page.setViewportSize(size);
	await frames(page);
}

const PER_TEST = 8;
for (const [area, screens] of AREAS) {
	const parts = Math.ceil(screens({ workspace: '', project: '' }).length / PER_TEST);
	for (let part = 0; part < parts; part++) {
		test(`the document never scrolls: ${area} screens, part ${part + 1} of ${parts}`, async ({
			page
		}) => {
			test.setTimeout(120_000);
			await page.setViewportSize({ width: 1440, height: 900 });
			const at = await open(page, 'light', 'id');
			const found: string[] = [];
			for (const path of screens(at).slice(part * PER_TEST, (part + 1) * PER_TEST)) {
				await settle(page, path);
				const overflow = await documentOverflow(page);
				if (overflow > 0) found.push(`${path}: the document scrolls ${overflow}px`);
			}
			expect(found).toEqual([]);
		});
	}
}

/** Signs in to the self-hosted demo (the owner, also its operator) in Indonesian. */
async function selfHosted(page: Page, theme: 'light' | 'dark', analytics = true) {
	await page.addInitScript(
		([theme, analytics]) => {
			localStorage.setItem('theme', theme);
			localStorage.setItem('locale', 'id');
			sessionStorage.setItem('oxarium-mock-latency', '0');
			if (!analytics) sessionStorage.setItem('oxarium-mock-analytics', '0');
		},
		[theme, analytics] as const
	);
	await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.waitForLoadState('networkidle');
	const hrefs = await page
		.locator('main a[href*="/p/"]')
		.evaluateAll((links) => [
			...new Set(
				links
					.map((a) => a.getAttribute('href')?.match(/^\/w\/[^/]+\/p\/[^/?#]+/)?.[0])
					.filter((href): href is string => Boolean(href))
			)
		]);
	expect(hrefs.length).toBeGreaterThan(0);
	return hrefs;
}

for (const theme of ['light', 'dark'] as const) {
	for (const analytics of [true, false]) {
		test(`Today leaves no hole beside a card (${theme}, analytics ${analytics ? 'on' : 'off'})`, async ({
			page
		}) => {
			test.setTimeout(120_000);
			const found: string[] = [];
			for (const width of [1280, 1440]) {
				await page.setViewportSize({ width, height: 900 });
				const projects = await selfHosted(page, theme, analytics);
				for (const [i, project] of projects.entries()) {
					await settle(page, project);
					for (const hole of await holes(page)) found.push(`${project} at ${width}: ${hole}`);
					if (width === 1440)
						await shot(page, `today-${i}-analytics-${analytics ? 'on' : 'off'}-${theme}`);
				}
			}
			expect(found).toEqual([]);
		});
	}

	test(`database settings use the width (${theme})`, async ({ page }) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width: 1440, height: 900 });
		const projects = await selfHosted(page, theme);
		await page.goto('/w/acme/projects');
		await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
		await expect(page).toHaveURL(/\/p\/[^/]+$/);
		expect(projects.length).toBeGreaterThan(0);
		await settle(page, `${new URL(page.url()).pathname}/env/production/database/settings`);
		const config = await page.getByTestId('db-settings-config').boundingBox();
		const schedule = await page.getByTestId('db-settings-schedule').boundingBox();
		expect(config && schedule).toBeTruthy();
		// Side by side: the schedule column starts where the configuration column ends.
		expect(schedule!.x).toBeGreaterThan(config!.x + config!.width - 1);
		expect(Math.abs(schedule!.y - config!.y)).toBeLessThan(2);
		// The unit is in the query-timeout field, not its label.
		await expect(page.locator('#db-timeout-unit')).toHaveText('detik');
		await shot(page, `db-settings-${theme}`);

		// A narrow window: one column, the same order.
		await page.setViewportSize({ width: 900, height: 900 });
		const narrowConfig = await page.getByTestId('db-settings-config').boundingBox();
		const narrowSchedule = await page.getByTestId('db-settings-schedule').boundingBox();
		expect(narrowSchedule!.y).toBeGreaterThan(narrowConfig!.y + narrowConfig!.height - 1);
		if (theme === 'light') await shot(page, 'db-settings-900-light');
	});

	// The owner's rule: a card is a white sheet on the paper, in the dark theme too.
	test(`cards stand off the paper as drawn (${theme})`, async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const { workspace, project } = await open(page, theme, 'id');
		const found: string[] = [];
		for (const path of [
			`${project}/auth`,
			`${project}/env/production/webhooks`,
			`${workspace}/sign-in`
		]) {
			await settle(page, path);
			const contrast = await cardOnPaper(page);
			if (contrast < 1.15) found.push(`${path}: ${contrast.toFixed(2)}`);
		}
		expect(found).toEqual([]);
	});

	// One test per page, so a failure names it. Each finds its own address: an account page from
	// the users list, the person from the account page.
	const BLANK: [
		string,
		(page: Page, at: { workspace: string; project: string }) => Promise<string>
	][] = [
		// Today of a project with nothing deployed yet (the shots' today-0).
		[
			'today-0',
			(page, { workspace }) =>
				firstLink(page, `${workspace}/projects`, 'main a[href*="/p/"]:has-text("Billing API")')
		],
		['webhooks', async (_, { project }) => `${project}/env/production/webhooks`],
		['sign-up', async (_, { project }) => `${project}/auth/sign-up`],
		['workspace sign-in', async (_, { workspace }) => `${workspace}/sign-in`],
		['database settings', async (_, { project }) => `${project}/env/production/database/settings`],
		[
			'data api on',
			async (page, { project }) => {
				const path = `${project}/env/production/database/settings`;
				await page.goto(path);
				await page.getByTestId('data-api-turn-on').click();
				await page
					.getByTestId('data-api-server')
					.getByText('Tidak, server saya melihat semua baris')
					.click();
				await page.getByTestId('data-api-confirm').click();
				await expect(page.getByTestId('data-api-confirm')).toHaveCount(0);
				return path;
			}
		],
		[
			'account',
			(page, at) => firstLink(page, `${at.project}/auth`, 'main a[href*="/auth/users/"]')
		],
		[
			'person',
			async (page, at) =>
				firstLink(
					page,
					await firstLink(page, `${at.project}/auth`, 'main a[href*="/auth/users/"]'),
					`main a[href^="${at.workspace}/users/"]`
				)
		]
	];
	for (const [name, find] of BLANK) {
		test(`${name} leaves no blank paper beside a column (${theme})`, async ({ page }) => {
			await page.setViewportSize({ width: 1440, height: 900 });
			const at = await open(page, theme, 'id');
			await settle(page, await find(page, at));
			await shot(page, `blank-${name.replaceAll(' ', '-')}-${theme}`);
			expect(await blankBeside(page)).toEqual([]);
			// Every column of every table shows at this width: none scrolls sideways.
			const clipped = await page.evaluate(() =>
				[...document.querySelectorAll('main table')]
					.map((table) => table.parentElement!)
					.filter((box) => box.scrollWidth > box.clientWidth + 1)
					.map((box) => `${box.scrollWidth} > ${box.clientWidth}: ${box.textContent!.slice(0, 40)}`)
			);
			expect(clipped).toEqual([]);
		});
	}

	for (const [name, path, server] of [
		['workspace settings', (at) => `${at.workspace}/settings`],
		['payments', (at) => `${at.workspace}/billing`],
		['provider', (at) => `${at.project}/billing/provider`],
		['alert rules', (at) => `${at.workspace}/alerts/rules`],
		['profile', () => '/account'],
		['security', () => '/account/security'],
		// Nothing waits for anybody and there are no plans: no empty column is kept for them.
		['first page', (at) => at.workspace, 'installed']
	] as [string, (at: { workspace: string; project: string }) => string, Server?][]) {
		test(`${name} uses the width of the page (${theme})`, async ({ page }) => {
			await page.setViewportSize({ width: 1440, height: 900 });
			const at = await open(page, theme, 'id', server);
			await settle(page, path(at));
			await shot(page, `width-${name.replaceAll(' ', '-')}-${theme}`);
			expect(await blankHalf(page)).toEqual([]);
			expect(await blankBeside(page)).toEqual([]);
			// The narrowest window with two columns: no table scrolls sideways, no row breaks.
			await page.setViewportSize({ width: 1280, height: 900 });
			await expect.poll(() => documentOverflow(page)).toBe(0);
			await shot(page, `width-${name.replaceAll(' ', '-')}-1280-${theme}`);
			const clipped = await page.evaluate(() =>
				[...document.querySelectorAll('main table')]
					.map((table) => table.parentElement!)
					.filter((box) => box.scrollWidth > box.clientWidth + 1)
					.map((box) => `${box.scrollWidth} > ${box.clientWidth}: ${box.textContent!.slice(0, 40)}`)
			);
			expect(clipped).toEqual([]);
		});
	}

	test(`the pages before the app are one card on the paper (${theme})`, async ({ page }) => {
		test.setTimeout(120_000);
		const desktop = { width: 1440, height: 900 };
		const phone = { width: 390, height: 844 };
		const look = async (name: string) => {
			for (const size of [desktop, phone]) {
				await page.setViewportSize(size);
				await shot(page, `${name}-${size.width}-${theme}`);
				expect(await page.locator('main [data-card]').count()).toBe(1);
				expect(await cardOnPaper(page), `${name} at ${size.width}`).toBeGreaterThan(1.15);
				const wider = await page.evaluate(
					() => document.documentElement.scrollWidth - window.innerWidth
				);
				expect(wider, `${name} at ${size.width}`).toBeLessThanOrEqual(0);
			}
			await page.setViewportSize(desktop);
		};
		await page.setViewportSize(desktop);
		await open(page, theme, 'id', 'installed');

		// Signed out: the sign-in page.
		await page.evaluate(() => fetch('/v1/auth/logout', { method: 'POST' }));
		await settle(page, '/login');
		await look('login');

		// A server nobody has set up yet: its owner, then their second step.
		await settle(page, '/setup?mock=reset');
		await look('setup');
		await page.locator('#setup_token').fill('mock-setup-token');
		await page.locator('#name').fill('Rani Wijaya');
		await page.locator('#email').fill('rani@example.com');
		await page.locator('#password').fill('correct horse battery');
		await page.locator('#workspace_name').fill('Acme');
		await page.locator('main button[type="submit"]').click();
		const key = page.locator('main code').first();
		await expect(key).toBeVisible();
		await shot(page, `second-step-1440-${theme}`);
		expect(await blankHalf(page)).toEqual([]);
		await page.setViewportSize(phone);
		// On a phone the key stands under the picture, on two lines at most.
		const picture = (await page.locator('main form svg').first().boundingBox())!;
		const text = (await key.boundingBox())!;
		expect(text.y).toBeGreaterThan(picture.y + picture.height);
		expect(text.height).toBeLessThan(60);
		await shot(page, `second-step-390-${theme}`);

		// The team on a phone: name and address, and the role under them.
		const { workspace } = await open(page, theme, 'id');
		await settle(page, `${workspace}/members`);
		expect(await spilled(page)).toEqual([]);
		await shot(page, `team-390-${theme}`);
	});

	test(`the workspace database page fits its window (${theme})`, async ({ page }) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width: 1440, height: 900 });
		const { workspace } = await open(page, theme, 'id');
		await settle(page, `${workspace}/database`);
		expect(await documentOverflow(page)).toBe(0);
		await shot(page, `workspace-db-${theme}`);
	});
}

test('the sign-in line of a new token stays readable on a phone', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const { workspace } = await open(page, 'light', 'en', 'installed');
	await page.goto(`${workspace}/tokens?deploy=1`);
	const sheet = page.getByRole('dialog');
	await sheet.getByRole('button', { name: 'Create token' }).click();
	const line = sheet.getByTestId('token-login').locator('code');
	await expect(line).toContainText('oxa login --api-url http');
	await expect(sheet.getByRole('button', { name: 'Copy the sign-in command' })).toBeVisible();
	// Three rows of text at most: the button beside it leaves the line its room.
	expect((await line.boundingBox())!.height).toBeLessThan(80);
});
