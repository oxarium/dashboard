import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { heroHtml, type Composition, type Theme } from './readme/hero';

// The pictures of the public README (docs/images of the oxarium repository): eight screens of the
// self-hosted demo in light and dark at 1440 x 900 (Analytics 1600 x 1000), twice the pixels; the hero in its two
// compositions; the card of a shared link. Run on demand, for every release:
//   README_SHOTS=<dir> npx playwright test readme-shots
// CI runs it on the branch ci/readme-shots and keeps the directory as an artifact.
const DIR = process.env.README_SHOTS;
test.skip(!DIR, 'the README pictures only on demand (README_SHOTS=<dir>)');
test.use({
	timezoneId: 'Asia/Jakarta',
	viewport: { width: 1440, height: 900 },
	deviceScaleFactor: 2
});

const MAX_BYTES = 300_000;

/** A PNG as WebP, at the best quality that stays under `max` bytes (encoded by the browser). */
async function webp(browser: Browser, png: Buffer, max = MAX_BYTES): Promise<Buffer> {
	const context = await browser.newContext();
	const page = await context.newPage();
	try {
		for (const quality of [0.92, 0.88, 0.84, 0.8, 0.76, 0.72, 0.68, 0.64]) {
			const encoded = await page.evaluate(
				async ([data, quality]) => {
					const blob = await (await fetch(`data:image/png;base64,${data}`)).blob();
					const bitmap = await createImageBitmap(blob);
					const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
					canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
					const out = await canvas.convertToBlob({ type: 'image/webp', quality });
					const bytes = new Uint8Array(await out.arrayBuffer());
					let text = '';
					for (let i = 0; i < bytes.length; i += 0x8000)
						text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
					return btoa(text);
				},
				[png.toString('base64'), quality] as const
			);
			const bytes = Buffer.from(encoded, 'base64');
			expect(bytes.subarray(8, 12).toString('latin1'), 'the browser wrote WebP').toBe('WEBP');
			if (bytes.length <= max) return bytes;
		}
		throw new Error(`no quality fits ${max} bytes`);
	} finally {
		await context.close();
	}
}

/** A page of the console once it has stopped loading and its print has faded in. */
async function settle(page: Page) {
	await expect(page.locator('main h1').first()).toBeVisible({ timeout: 15_000 });
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible')).toHaveCount(0);
	await page.waitForTimeout(900);
}

function save(name: string, bytes: Buffer) {
	writeFileSync(`${DIR}/${name}`, bytes);
	console.info(`${name}: ${(bytes.length / 1000).toFixed(0)} KB`);
}

for (const theme of ['light', 'dark'] as const) {
	test(`README pictures, ${theme}`, async ({ page, browser }) => {
		test.setTimeout(300_000);
		mkdirSync(DIR!, { recursive: true });
		await page.addInitScript(
			([theme]) => {
				localStorage.setItem('theme', theme);
				localStorage.setItem('locale', 'en');
				sessionStorage.setItem('oxarium-mock-latency', '0');
				// A quiet day of a busy small shop: nothing firing, thousands of visitors a week.
				sessionStorage.setItem('oxarium-mock-alerts', 'calm');
				sessionStorage.setItem('oxarium-mock-analytics-v2', 'busy');
				// Sample data a careful reader does not trip over (src/lib/mock/sample.ts).
				sessionStorage.setItem('oxarium-mock-sample', 'shop');
			},
			[theme]
		);
		await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
		// The self-hosted edition: no plans, no admin console, the server's own domain.
		await page.goto('/?mock=demo');
		await expect(page).toHaveURL(/\/w\/acme$/);
		await page.goto('/w/acme/projects');
		await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
		await expect(page).toHaveURL(/\/p\/[^/]+$/);
		const project = new URL(page.url()).pathname;

		type Screen = [string, string, (() => Promise<void>)?, { width: number; height: number }?];
		const screens: Screen[] = [
			['today', project],
			['compute', `${project}/env/production/compute`],
			[
				'database',
				`${project}/env/production/database/tables`,
				async () => {
					await page.getByRole('button', { name: /^orders(\s|$)/ }).click();
					await expect(page.getByRole('grid', { name: 'public.orders' })).toBeVisible();
				}
			],
			['auth', `${project}/auth`],
			// Taller, so that rows of Pages and Sources are in it.
			['analytics', `${project}/analytics`, undefined, { width: 1600, height: 1000 }],
			['billing', `${project}/billing`],
			['apps', '/w/acme/apps'],
			[
				'backups',
				'/w/acme/apps/nextcloud',
				async () => {
					// Installed some nights ago.
					await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-nights', '9'));
					await page.getByRole('button', { name: 'Install', exact: true }).click();
					await expect(page.getByRole('link', { name: 'Open app' })).toBeVisible({
						timeout: 30_000
					});
					await page.goto(`${new URL(page.url()).pathname}/backups`);
					await settle(page);
				}
			]
		];
		let today: Buffer | undefined;
		for (const [name, path, prepare, size] of screens) {
			await page.setViewportSize(size ?? { width: 1440, height: 900 });
			await page.goto(path);
			await settle(page);
			if (prepare) {
				await prepare();
				await page.waitForTimeout(600);
			}
			const png = await page.screenshot();
			if (name === 'today') today = png;
			save(`${name}-${theme}.webp`, await webp(browser, png));
		}

		// The hero and the card: a page of their own on the build's origin, for its fonts, paper and prints.
		const shot = `data:image/png;base64,${today!.toString('base64')}`;
		const render = async (
			composition: Composition | 'card',
			t: Theme,
			size: { width: number; height: number }
		) => {
			const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
			const hero = await context.newPage();
			const origin = new URL(page.url()).origin;
			await hero.route(`${origin}/readme/hero.html`, (route) =>
				route.fulfill({ contentType: 'text/html', body: heroHtml({ composition, theme: t, shot }) })
			);
			await hero.goto(`${origin}/readme/hero.html`);
			await hero.evaluate(() => document.fonts.ready);
			await expect(hero.locator('.print img')).toHaveJSProperty('complete', true);
			await expect(hero.locator('.sheet img')).toHaveJSProperty('complete', true);
			const png = await hero.screenshot();
			await context.close();
			return png;
		};
		for (const [composition, height] of [
			['ledger', 1540],
			['horizon', 1500]
		] as const)
			save(
				`hero-${composition}-${theme}.webp`,
				await webp(browser, await render(composition, theme, { width: 2400, height }))
			);
		if (theme === 'light') {
			const card = await render('card', 'light', { width: 1280, height: 640 });
			expect(card.length, 'the card stays under 1 MB').toBeLessThan(1024 * 1024);
			save('social-preview.png', card);
		}
	});
}
