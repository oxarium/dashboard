import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// A shell in a running container (Compute, Terminal). With SHOTS=<dir> it leaves pictures too.
const DIR = process.env.SHOTS;

/** WCAG 2.2 AA violations of what is on screen now, one line per element. */
async function axe(page: Page): Promise<string[]> {
	const result = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	return result.violations.flatMap((violation) =>
		violation.nodes.map(
			(node) => `${violation.id}: ${node.target.join(' ')} ${node.failureSummary?.slice(0, 260)}`
		)
	);
}

/** Fails the test on any CSP / Trusted Types violation, uncaught error or console error. */
function watch(page: Page): string[] {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
			problems.push(`console.error: ${message.text()}`);
	});
	return problems;
}

/** The demo's shop, signed in as its owner. */
async function openShop(page: Page, theme: 'light' | 'dark' = 'light', locale = 'en') {
	await page.addInitScript(
		([theme, locale]) => {
			localStorage.setItem('theme', theme);
			localStorage.setItem('locale', locale);
			sessionStorage.setItem('oxarium-mock-latency', '0');
			document.addEventListener('securitypolicyviolation', (event) => {
				console.error(`Content Security Policy violation: ${event.violatedDirective}`);
			});
		},
		[theme, locale]
	);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await page.waitForURL(/\/p\/[^/]+$/);
	return `${page.url()}/env/production/compute`;
}

const screen = (page: Page) => page.getByTestId('terminal');
async function run(page: Page, line: string) {
	await page.keyboard.type(line);
	await page.keyboard.press('Enter');
}

test('a shell from the service’s menu: typed in, resized, left, ended, opened again', async ({
	page
}) => {
	const problems = watch(page);
	const compute = await openShop(page);
	await page.goto(`${compute}/services`);
	await page.getByRole('button', { name: 'Actions: web' }).click();
	await page.getByRole('menuitem', { name: 'Terminal' }).click();
	await expect(page).toHaveURL(/\/compute\/terminal\?service=web$/);
	await expect(page.getByRole('status')).toContainText('Connected');
	await expect(screen(page)).toContainText('app@web:/app$');
	await expect(page.getByRole('textbox', { name: 'Terminal: web' })).toBeFocused();

	await run(page, 'whoami');
	await run(page, 'ls');
	await run(page, 'echo $NODE_ENV');
	await run(page, 'nothere');
	await expect(screen(page)).toContainText('node_modules');
	await expect(screen(page)).toContainText('production');
	await expect(screen(page)).toContainText('sh: 1: nothere: not found');
	expect(await axe(page)).toEqual([]);

	// The rules of the terminal are on the page, though the policy lets no <style> element work.
	const font = await screen(page)
		.locator('.xterm-rows')
		.evaluate((rows) => getComputedStyle(rows).fontFamily);
	expect(font).toContain('Geist Mono');

	// The shell hears the window's size.
	const size = async () => {
		await run(page, 'clear');
		await run(page, 'stty size');
		const rows = screen(page).locator('.xterm-rows');
		await expect(rows).toContainText(/stty size\s*\d+ \d+/);
		return /stty size\s*(\d+) (\d+)/
			.exec((await rows.textContent()) ?? '')!
			.slice(1)
			.map(Number);
	};
	const [rows, cols] = await size();
	await page.setViewportSize({ width: 900, height: 600 });
	await expect(async () => {
		const [lower, narrower] = await size();
		expect(lower).toBeLessThan(rows);
		expect(narrower).toBeLessThan(cols);
	}).toPass({ timeout: 10_000 });

	// Tab belongs to the shell; after Escape it leaves the terminal.
	const input = page.getByRole('textbox', { name: 'Terminal: web' });
	await page.keyboard.press('Tab');
	await expect(input).toBeFocused();
	await page.keyboard.press('Escape');
	await page.keyboard.press('Shift+Tab');
	await expect(input).not.toBeFocused();
	await input.focus();

	await run(page, 'exit 3');
	await expect(page.getByRole('status')).toHaveText('The shell ended with code 3.');
	await page.getByRole('button', { name: 'Open again' }).click();
	await expect(page.getByRole('status')).toContainText('Connected');
	await expect(screen(page)).toContainText('app@web:/app$');
	await expect(screen(page)).not.toContainText('exit 3');
	expect(problems).toEqual([]);
});

test('the terminal page opens nothing by itself, and goes from one service to another', async ({
	page
}) => {
	const problems = watch(page);
	const compute = await openShop(page);
	await page.goto(compute);
	await page
		.getByRole('navigation', { name: 'Compute' })
		.getByRole('link', { name: 'Terminal' })
		.click();
	await expect(page.getByText('No terminal is open.')).toBeVisible();
	expect(await axe(page)).toEqual([]);
	await page.getByRole('button', { name: 'Open terminal' }).click();
	await expect(screen(page)).toContainText('app@web:/app$');

	// A cron job has nothing that runs: it is not offered.
	await page.getByRole('combobox', { name: 'Service' }).click();
	await expect(page.getByRole('option')).toHaveText(['web', 'api', 'worker']);
	await page.getByRole('option', { name: 'worker' }).click();
	await expect(screen(page)).toContainText('app@worker:/app$');
	await expect(screen(page)).not.toContainText('app@web');

	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(page.getByText('No terminal is open.')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Open terminal' })).toBeFocused();
	// Nothing of it stays behind on the page.
	expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(0);
	expect(problems).toEqual([]);
});

test('a terminal that is refused says why, and the page is as before', async ({ page }) => {
	const problems = watch(page);
	const compute = await openShop(page);
	await page.goto(`${compute}/terminal`);
	const opener = page.getByRole('button', { name: 'Open terminal' });
	await expect(opener).toBeVisible();
	await page.evaluate(() => {
		const refused = { type: 'about:blank', title: 'Conflict', status: 409 };
		const data = JSON.stringify({ refused: { ...refused, code: 'service_not_running' } });
		function Refuses() {
			const socket = new EventTarget();
			setTimeout(() => socket.dispatchEvent(new Event('open')));
			return Object.assign(socket, {
				readyState: 1,
				binaryType: '',
				send: () => void socket.dispatchEvent(new MessageEvent('message', { data })),
				close: () => undefined
			});
		}
		window.WebSocket = Object.assign(Refuses, { OPEN: 1 }) as unknown as typeof WebSocket;
	});
	await opener.click();
	await expect(page.getByRole('alert')).toContainText(
		'Nothing of this service is running right now.'
	);
	await expect(opener).toBeFocused();
	expect(await axe(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test('on a phone the row of sections shows the one that is open', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const compute = await openShop(page);
	await page.goto(`${compute}/terminal`);
	const sections = page.getByRole('navigation', { name: 'Compute' });
	await expect(sections.getByRole('link', { name: 'Terminal' })).toBeInViewport({ ratio: 0.95 });
	await page.goto(compute);
	await expect(sections.getByRole('link', { name: 'Overview' })).toBeInViewport({ ratio: 0.95 });
});

for (const [locale, theme, width] of [
	['en', 'light', 1440],
	['id', 'dark', 1440],
	['id', 'light', 390]
] as const)
	test(`pictures of the terminal, ${locale} ${theme} ${width}`, async ({ page }) => {
		test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
		await page.setViewportSize({ width, height: 900 });
		await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
		const compute = await openShop(page, theme, locale);
		const shot = (name: string) =>
			page.screenshot({ path: `${DIR}/terminal-${name}-${locale}-${theme}-${width}.png` });
		await page.goto(`${compute}/terminal`);
		await expect(page.locator('main h1').first()).toBeVisible();
		await page.waitForTimeout(400);
		await shot('closed');
		await page.goto(`${compute}/terminal?service=web`);
		await expect(screen(page)).toContainText('app@web:/app$');
		for (const line of ['ls', 'env', 'nothere', 'date']) await run(page, line);
		await page.waitForTimeout(300);
		await shot('open');
		await run(page, 'exit');
		await expect(screen(page)).toContainText('exit');
		await page.waitForTimeout(300);
		await shot('ended');
	});
