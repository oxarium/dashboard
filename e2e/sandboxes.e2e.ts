import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Sandboxes (Compute, Sandboxes): made, gone into, given more time, ended, and switched off. With
// SHOTS=<dir> it leaves pictures too.
const DIR = process.env.SHOTS;
// A dialog that is still fading in has no contrast yet.
test.use({ reducedMotion: 'reduce' });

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

/** The demo's shop, signed in as its owner. Answers the address of its project. */
async function openShop(
	page: Page,
	{ theme = 'light', locale = 'en', server = '' } = {}
): Promise<string> {
	await page.addInitScript(
		([theme, locale, server]) => {
			localStorage.setItem('theme', theme);
			localStorage.setItem('locale', locale);
			sessionStorage.setItem('oxarium-mock-latency', '0');
			if (server) sessionStorage.setItem('oxarium-mock-sandboxes', server);
			document.addEventListener('securitypolicyviolation', (event) => {
				console.error(`Content Security Policy violation: ${event.violatedDirective}`);
			});
		},
		[theme, locale, server]
	);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await page.waitForURL(/\/p\/[^/]+$/);
	return page.url();
}

const living = (page: Page) => page.getByTestId('sandboxes-living').getByRole('listitem');
const over = (page: Page) => page.getByTestId('sandboxes-ended').getByRole('listitem');
const screen = (page: Page) => page.getByTestId('terminal');

test('one is made, gone into, asked for a port, given more time and ended', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	const project = await openShop(page);
	await page.goto(`${project}/env/production/compute`);
	await page
		.getByRole('navigation', { name: 'Compute' })
		.getByRole('link', { name: 'Sandboxes' })
		.click();
	await expect(living(page)).toHaveCount(2);
	await expect(over(page)).toHaveCount(4);
	await expect(living(page).first()).toContainText('python:3.14-slim');
	await expect(living(page).first()).toContainText('task: invoice-totals');
	await expect(over(page).nth(1)).toContainText('Ran out of memory');
	expect(await axe(page)).toEqual([]);

	// Everything is filled in; an image is only named by whoever wants another one.
	await page.getByRole('button', { name: 'New sandbox' }).click();
	const dialog = page.getByRole('dialog', { name: 'New sandbox' });
	expect(await axe(page)).toEqual([]);
	await dialog.getByLabel('Image').fill('Not An Image');
	await dialog.getByRole('button', { name: 'Create sandbox' }).click();
	await expect(dialog.getByLabel('Image')).toHaveAttribute('aria-invalid', 'true');
	await dialog.getByLabel('Image').fill('node:24-slim');
	await dialog.getByRole('combobox', { name: 'Memory' }).click();
	await page.getByRole('option', { name: '8 GiB' }).click();
	await dialog.getByRole('button', { name: 'Create sandbox' }).click();
	await expect(dialog).toContainText('Sandboxes of this server have at most 2 GiB together.');
	await dialog.getByRole('combobox', { name: 'Memory' }).click();
	await page.getByRole('option', { name: '256 MiB' }).click();
	await dialog.getByRole('switch', { name: 'Internet access' }).click();
	await dialog.getByRole('button', { name: 'Create sandbox' }).click();

	// Its page is there at once, and the shell as soon as it runs.
	await expect(page).toHaveURL(/\/compute\/sandboxes\/[0-9a-f-]{36}$/);
	await expect(page.getByRole('heading', { name: 'node:24-slim' })).toBeVisible();
	await expect(page.getByText('No internet')).toBeVisible();
	await expect(screen(page)).toContainText('/work$', { timeout: 15_000 });
	await expect(page.getByRole('status').filter({ hasText: 'Connected' })).toBeVisible();
	await page.keyboard.type("python3 -c 'print(6 * 7)'");
	await page.keyboard.press('Enter');
	await expect(screen(page)).toContainText(/\n?42/);
	expect(await axe(page)).toEqual([]);
	await page.keyboard.type('exit');
	await page.keyboard.press('Enter');
	await expect(page.getByText('The shell ended.')).toBeVisible();
	await page.getByRole('button', { name: 'Open again' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Connected' })).toBeVisible();

	await page.getByRole('button', { name: 'Open a port' }).click();
	const port = page.getByRole('dialog', { name: 'Open a port' });
	await port.getByLabel('Port', { exact: true }).fill('70000');
	await port.getByRole('button', { name: 'Get the link' }).click();
	await expect(port).toContainText('Enter a port from 1 to 65535.');
	await port.getByLabel('Port', { exact: true }).fill('5173');
	await port.getByRole('button', { name: 'Get the link' }).click();
	await expect(port.getByRole('link', { name: 'Open' })).toHaveAttribute(
		'href',
		/^https:\/\/sbx-[a-z0-9]{16}\.apps\.example\.com\/\?key=/
	);
	expect(await axe(page)).toEqual([]);
	await port.getByRole('button', { name: 'Close' }).first().click();

	await expect(page.getByText(/^Ends in ((59|60) min|1 hr)/)).toBeVisible();
	await page.getByRole('button', { name: 'More time' }).click();
	await expect(page.getByRole('menuitem')).toHaveText([
		'4 h from now',
		'Until its 24 hours are over'
	]);
	await page.getByRole('menuitem', { name: '4 h from now' }).click();
	await expect(page.getByText(/^Ends in (3|4) hr/)).toBeVisible();

	await page.getByRole('button', { name: 'End', exact: true }).click();
	const asked = page.getByRole('alertdialog');
	await expect(asked).toContainText('its files are deleted');
	await asked.getByRole('button', { name: 'End', exact: true }).click();
	await expect(page).toHaveURL(/\/compute\/sandboxes$/);
	await expect(living(page)).toHaveCount(2);
	await expect(over(page)).toHaveCount(5);
	await expect(over(page).first()).toContainText('node:24-slim');
	await over(page).nth(4).getByRole('link').click();
	await expect(page.getByText('The image could not be loaded')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Open a port' })).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('a project without any says how the first one comes about', async ({ page }) => {
	const problems = watch(page);
	const project = await openShop(page);
	await page.goto(`${project}/env/preview/compute/sandboxes`);
	await expect(page.getByRole('heading', { name: 'No sandboxes yet' })).toBeVisible();
	await expect(page.getByTestId('empty-guide')).toContainText('oxa sandbox run');
	expect(await axe(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test('an admin says who may start them, and what is no longer allowed ends', async ({ page }) => {
	const problems = watch(page);
	const project = await openShop(page);
	await page.goto(`${project}/settings`);
	const use = page.getByRole('combobox', { name: 'Sandboxes' });
	await expect(use).toHaveText('People and their tokens');
	await use.click();
	await page.getByRole('option', { name: "Also the project's own code" }).click();
	await expect(page.getByText("Whoever has this project's secret key")).toBeVisible();

	// Its key is changed where its sandboxes are.
	await page.goto(`${project}/env/production/compute/sandboxes`);
	const key = page.getByRole('region', { name: "From the project's own code" });
	await key.getByRole('button').click();
	await page.getByRole('alertdialog').getByRole('button').last().click();
	const shown = page.getByRole('dialog');
	await expect(shown).toContainText('oxs_');
	await expect(shown).toContainText("Whoever has this project's secret key");
	expect(await axe(page)).toEqual([]);
	await shown.getByRole('button', { name: 'Done' }).click();
	await expect(shown).toHaveCount(0);

	await page.goto(`${project}/settings`);
	await use.click();
	await page.getByRole('option', { name: 'Off', exact: true }).click();
	const asked = page.getByRole('alertdialog');
	await expect(asked).toContainText('Those that are running end now');
	await expect(use).toHaveText("Also the project's own code");
	await asked.getByRole('button', { name: 'Turn off' }).click();
	await expect(use).toHaveText('Off');

	await page.goto(`${project}/env/production/compute/sandboxes`);
	await expect(page.getByText('Sandboxes are off for this project')).toBeVisible();
	await expect(page.getByRole('button', { name: 'New sandbox' })).toHaveCount(0);
	await expect(over(page)).toHaveCount(6);
	await expect(over(page).first()).toContainText('Turned off');
	expect(await axe(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test('an operator says how much memory they have on the server', async ({ page }) => {
	const problems = watch(page);
	await openShop(page);
	await page.goto('/servers/installation');
	const memory = page.getByRole('combobox', { name: 'Memory for all of them together' });
	await expect(memory).toHaveText('Automatic, a quarter');
	await memory.click();
	await page.getByRole('option', { name: '1 GiB' }).click();
	await expect(memory).toHaveText('1 GiB');
	expect(await axe(page)).toEqual([]);
	await memory.click();
	await page.getByRole('option', { name: 'Off', exact: true }).click();
	await expect(memory).toHaveText('1 GiB');
	await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
	await expect(memory).toHaveText('Off');
	expect(problems).toEqual([]);
});

test('a server without them does not speak of them, and says its operator why', async ({
	page
}) => {
	const problems = watch(page);
	const project = await openShop(page, { server: 'no_sandbox' });
	await page.goto(`${project}/env/production/compute`);
	const sections = page.getByRole('navigation', { name: 'Compute' });
	await expect(sections.getByRole('link', { name: 'Terminal' })).toBeVisible();
	await expect(sections.getByRole('link', { name: 'Sandboxes' })).toHaveCount(0);
	await page.goto('/servers/installation');
	await expect(page.getByText('because its apps run without gVisor')).toBeVisible();
	expect(problems).toEqual([]);
});

for (const [locale, theme, width] of [
	['en', 'light', 1440],
	['id', 'dark', 1440],
	['id', 'light', 390],
	['en', 'dark', 390]
] as const)
	test(`pictures of sandboxes, ${locale} ${theme} ${width}`, async ({ page }) => {
		test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
		test.slow();
		await page.setViewportSize({ width, height: 900 });
		await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
		const project = await openShop(page, { theme, locale });
		const shot = async (name: string) => {
			await page.waitForTimeout(400);
			await page.screenshot({
				path: `${DIR}/sandboxes-${name}-${locale}-${theme}-${width}.png`,
				fullPage: name === 'settings' || name === 'server'
			});
		};
		const list = `${project}/env/production/compute/sandboxes`;
		await page.goto(list);
		await expect(living(page)).toHaveCount(2);
		await shot('list');
		await page.locator('main header button, main button').first().click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await shot('new');
		await page.keyboard.press('Escape');
		await living(page).first().getByRole('link').click();
		await expect(screen(page)).toContainText('/work$');
		for (const line of ['ls', "python3 -c 'print(6 * 7)'"]) {
			await page.keyboard.type(line);
			await page.keyboard.press('Enter');
		}
		await shot('one');
		await page.goto(list);
		await over(page).nth(1).getByRole('link').click();
		await shot('ended');
		await page.goto(`${project}/env/preview/compute/sandboxes`);
		await expect(page.getByTestId('empty-guide')).toBeVisible();
		await shot('none');
		await page.goto(`${project}/settings`);
		await expect(page.locator('#deploys-sandboxes')).toBeVisible();
		await shot('settings');
		await page.goto('/servers/installation');
		await expect(page.locator('#instance-sandboxes')).toBeVisible();
		await shot('server');
	});
