import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = process.env.SHOTS;
const words = (locale: string) =>
	JSON.parse(readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8')) as Record<
		string,
		string
	>;

/** Fails the test on any CSP / Trusted Types violation, uncaught error or console error. */
function watch(page: Page): string[] {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		const text = message.text();
		if (/Content Security Policy|TrustedHTML|TrustedScript|Trusted Type/i.test(text))
			problems.push(`console: ${text}`);
		else if (message.type() === 'error' && !text.startsWith('Failed to load resource'))
			problems.push(`console.error: ${text}`);
	});
	return problems;
}

/** WCAG 2.2 AA violations inside `scope`, as "rule: target" lines, once animations ended. */
async function axe(page: Page, scope: string): Promise<string[]> {
	await page.evaluate(() =>
		Promise.all(
			document
				.getAnimations()
				.filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
				.map((animation) => animation.finished.catch(() => undefined))
		)
	);
	const results = await new AxeBuilder({ page })
		.include(scope)
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	return results.violations.flatMap((violation) =>
		violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')}`)
	);
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
		// A ledger that does not add up: the one alert only a person closes.
		sessionStorage.setItem('oxarium-mock-alerts', 'ledger');
		document.addEventListener('securitypolicyviolation', (event) => {
			console.error(`Content Security Policy violation: ${event.violatedDirective}`);
		});
	});
});

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Alerts' });
const details = (page: Page) => page.getByRole('complementary', { name: 'Details' });

test('alerts: what fired, acknowledge one, rules and channels', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	const entry = page
		.getByRole('navigation', { name: 'Workspace navigation' })
		.getByRole('link', { name: 'Alerts' });
	await expect(entry).toContainText('2');
	await entry.click();
	await expect(page.getByRole('heading', { name: 'Alerts', level: 1 })).toBeVisible();

	// What still fires comes first.
	const fired = page.getByTestId('alerts').getByRole('listitem');
	const firing = fired.filter({ hasText: 'Firing' });
	await expect(fired).toHaveCount(6);
	await expect(fired.nth(0)).toContainText('Firing');
	await expect(fired.nth(1)).toContainText('Firing');
	await expect(firing).toHaveCount(2);

	// One alert beside the list, in the address; a ledger alert is closed by an admin.
	await page.getByRole('link', { name: /The ledger credits does not add up/ }).click();
	await expect(page).toHaveURL(/\?open=/);
	await expect(
		details(page).getByRole('heading', { name: 'Ledger does not add up' })
	).toBeVisible();
	await expect(details(page).getByRole('link', { name: 'credits' })).toBeVisible();
	expect(await axe(page, '.inspector')).toEqual([]);
	await details(page).getByRole('button', { name: 'Acknowledge' }).click();
	await expect(page.getByText('Alert acknowledged.')).toBeVisible();
	await expect(firing).toHaveCount(1);
	await expect(fired).toHaveCount(6);
	await expect(entry).toContainText('1');
	await page.keyboard.press('Escape');

	// An alert that resolves by itself has nothing to press.
	await page.getByRole('link', { name: /The last 10 deliveries/ }).click();
	await expect(details(page).getByRole('heading', { name: 'Webhook failing' })).toBeVisible();
	await expect(details(page).getByRole('link', { name: 'Checkout' })).toBeVisible();
	await expect(details(page).getByRole('button', { name: 'Acknowledge' })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(details(page)).toHaveCount(0);

	// Rules: a switch each, one that cannot be turned off, and the spike's two numbers.
	await tabs(page).getByRole('link', { name: 'Rules' }).click();
	const rules = page.getByTestId('alert-rules').getByRole('listitem');
	await expect(rules).toHaveCount(13);
	await expect(rules.filter({ hasText: 'Ledger does not add up' })).toContainText('Always on');
	// Beside them, where they are sent; a row there opens the channel.
	const sentTo = page.getByTestId('alert-sent-to').getByRole('listitem');
	await expect(sentTo).toHaveCount(3);
	await expect(sentTo.filter({ hasText: 'On call' })).toContainText('Active');
	const crash = page.getByRole('switch', { name: 'Crash loop' });
	await expect(crash).toBeChecked();
	await crash.click();
	await expect(crash).not.toBeChecked();
	const rate = page.getByLabel('Share of failed requests, in percent');
	await expect(rate).toHaveValue('5');
	await rate.fill('150');
	await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
	await rate.fill('2.5');
	await page.getByLabel('Failed requests, at least').fill('50');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Rule saved.')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
	expect(await axe(page, 'main')).toEqual([]);

	// Channels: where alerts go. A Telegram chat is linked after the channel is made.
	await tabs(page).getByRole('link', { name: 'Channels' }).click();
	const channels = page.getByTestId('alert-channels').getByRole('listitem');
	await expect(channels).toHaveCount(3);
	await expect(channels.filter({ hasText: 'Team' })).toContainText('Owners and admins');
	await expect(channels.filter({ hasText: 'On call' })).toContainText('Telegram, Acme on call');
	await page.getByRole('button', { name: 'Add channel' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add channel' });
	await dialog.getByLabel('Addresses').fill('not-an-address');
	await dialog.getByRole('button', { name: 'Add channel' }).click();
	await expect(dialog.getByText('Enter a valid email address.')).toBeVisible();
	await dialog.locator('label').filter({ hasText: 'Telegram' }).click();
	await dialog.getByLabel('Name').fill('Ops room');
	await dialog.getByRole('button', { name: 'Add channel' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(details(page).getByRole('heading', { name: 'Ops room' })).toBeVisible();
	await expect(details(page)).toContainText('Waiting for confirmation');
	await expect(details(page).getByRole('link', { name: /^https:\/\/t\.me\// })).toBeVisible();
	await expect(channels).toHaveCount(4);
	expect(await axe(page, '.inspector')).toEqual([]);

	// A chat that has not confirmed gets nothing; fewer rules apply at once.
	const sendTest = details(page).getByRole('button', { name: 'Send test' });
	const said = page.getByText('The test message was not delivered.');
	await sendTest.click();
	await expect(said).toBeVisible();
	// The pointer is still there: what the console says does not lie on the button.
	for (const viewport of [
		{ width: 390, height: 844 },
		{ width: 1280, height: 720 }
	]) {
		await page.setViewportSize(viewport);
		await sendTest.click({ trial: true });
		await expect(said).toBeVisible();
	}
	const certificate = details(page).getByRole('checkbox', { name: 'Certificate expiring' });
	await expect(certificate).toBeChecked();
	await certificate.click();
	await expect(certificate).not.toBeChecked();
	await details(page).getByRole('button', { name: 'Remove' }).click();
	await page
		.getByRole('alertdialog', { name: 'Remove Ops room?' })
		.getByRole('button', { name: 'Remove' })
		.click();
	await expect(page.getByText('Channel removed.')).toBeVisible();
	await expect(channels).toHaveCount(3);
	await expect(details(page)).toHaveCount(0);
	expect(await axe(page, 'main')).toEqual([]);

	expect(problems).toEqual([]);
});

test('alerts: too many messages is a calm note with when to try again', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/[^/]+$/);
	await page.goto(page.url() + '/alerts/channels');
	const channels = page.getByTestId('alert-channels').getByRole('listitem');
	await expect(channels).toHaveCount(3);
	// The workspace has two messages left: three addresses need three confirmations.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-alert-messages', '2'));
	await page.getByRole('button', { name: 'Add channel' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add channel' });
	await dialog.getByLabel('Addresses').fill('a@example.com b@example.com c@example.com');
	await dialog.getByRole('button', { name: 'Add channel' }).click();
	const note = dialog.getByRole('status');
	await expect(note).toHaveText('Too many messages for now. Try again in 3 min.');
	// Not an error, and what was typed stays.
	await expect(dialog.getByRole('alert')).toHaveCount(0);
	await expect(dialog.getByLabel('Addresses')).toHaveValue(/a@example\.com/);
	expect(await axe(page, '[role="dialog"]')).toEqual([]);

	// Two addresses fit. They wait for the people there to confirm.
	await dialog.getByLabel('Addresses').fill('a@example.com b@example.com');
	await dialog.getByRole('button', { name: 'Add channel' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(details(page)).toContainText('Waiting for confirmation');
	await expect(details(page)).toContainText(
		'Each address gets an email. Alerts start once someone opens its link and presses Receive alerts.'
	);

	// A test send is one more message than the workspace has left.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-alert-messages', '0'));
	await details(page).getByRole('button', { name: 'Send test' }).click();
	await expect(page.getByText('Too many messages for now. Try again in 3 min.')).toBeVisible();
	expect(problems).toEqual([]);
});

test('alerts: a server without them shows no Alerts area', async ({ page }) => {
	await page.addInitScript(() => sessionStorage.setItem('oxarium-mock-alerts', '0'));
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/[^/]+$/);
	const nav = page.getByRole('navigation', { name: 'Workspace navigation' });
	await expect(nav.getByRole('link', { name: 'Audit log' })).toBeVisible();
	await expect(nav.getByRole('link', { name: 'Alerts' })).toHaveCount(0);
	// The address still answers, and says why there is nothing.
	await page.goto(page.url() + '/alerts');
	await expect(page.locator('main')).toContainText("Alerts isn't on this server yet");
	await expect(page.getByTestId('alerts')).toHaveCount(0);
});

test('status: components, an incident from open to resolved', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/servers');
	await page
		.getByRole('navigation', { name: 'Server navigation' })
		.getByRole('link', { name: 'Status' })
		.click();
	await expect(page.getByRole('heading', { name: 'Status', level: 1 })).toBeVisible();

	// Every component with its last 90 days; the days that were not fine are also in words.
	const components = page.getByTestId('status-components').getByRole('listitem');
	await expect(components).toHaveCount(6);
	await expect(components.filter({ hasText: 'Builds and deploys' })).toContainText('Operational');
	await expect(
		page.getByRole('img', { name: '90 days: 2 degraded, 0 with an outage' })
	).toBeVisible();
	await expect(page.getByTestId('status-incidents')).toHaveCount(0);

	// An incident needs a title, what it is about and its first words.
	await page.getByRole('button', { name: 'Open incident' }).click();
	const dialog = page.getByRole('dialog', { name: 'Open incident' });
	await dialog.getByRole('button', { name: 'Open incident' }).click();
	await expect(dialog.getByText('Required.')).toHaveCount(3);
	await dialog.getByLabel('Title').fill('Slow builds');
	await dialog.getByRole('checkbox', { name: 'Builds and deploys' }).click();
	await dialog.getByLabel('Message').fill('We are looking into slow builds.');
	await dialog.getByRole('button', { name: 'Open incident' }).click();
	await expect(dialog).toHaveCount(0);

	// It opens beside the list, with what the status page says so far.
	const details = page.getByRole('complementary', { name: 'Details' });
	await expect(details.getByRole('heading', { name: 'Slow builds' })).toBeVisible();
	await expect(details).toContainText('We are looking into slow builds.');
	const incidents = page.getByTestId('status-incidents').getByRole('listitem');
	await expect(incidents).toHaveCount(1);
	await expect(incidents).toContainText('Investigating');
	expect(await axe(page, '.inspector')).toEqual([]);

	await details.locator('label').filter({ hasText: 'Monitoring' }).click();
	await details.getByLabel('Message').fill('A fix is out.');
	await details.getByRole('button', { name: 'Post update' }).click();
	await expect(details.getByRole('list', { name: 'Updates' }).getByRole('listitem')).toHaveCount(2);
	await expect(incidents).toContainText('Monitoring');

	// Resolved closes it and takes it off the page.
	await details.locator('label').filter({ hasText: 'Resolved' }).click();
	await details.getByLabel('Message').fill('Builds are back to normal.');
	await details.getByRole('button', { name: 'Post update' }).click();
	await expect(page.getByText('Incident resolved.')).toBeVisible();
	await expect(details).toHaveCount(0);
	await expect(page.getByTestId('status-incidents')).toHaveCount(0);
	expect(await axe(page, 'main')).toEqual([]);

	expect(problems).toEqual([]);
});

test('alerts go to Discord or any webhook, with news beside them', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/alerts/channels');
	const channels = page.getByTestId('alert-channels').getByRole('listitem');
	await expect(channels.filter({ hasText: '#deploys' })).toContainText(
		'Discord, discord.com/…x7Qa'
	);

	// An address of the wrong kind is said before the server is asked.
	await page.getByRole('button', { name: 'Add channel' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add channel' });
	await dialog.locator('label').filter({ hasText: 'Discord' }).click();
	await dialog.getByLabel('Webhook URL').fill('https://discord.com/channels/1/2');
	await dialog.getByRole('button', { name: 'Add channel' }).click();
	await expect(dialog.getByText('A Discord webhook starts with')).toBeVisible();
	expect(await axe(page, '[role=dialog]')).toEqual([]);
	await dialog.getByLabel('Webhook URL').fill('https://discord.com/api/webhooks/123456/Token_gone');
	await dialog.getByRole('button', { name: 'Add channel' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(details(page).getByRole('heading', { name: 'Discord' })).toBeVisible();

	const live = details(page).getByRole('checkbox', { name: 'A deployment went live' });
	await expect(live).not.toBeChecked();
	await live.click();
	await expect(live).toBeChecked();

	// Somebody deleted the webhook at Discord: the channel says so, and takes another address.
	await details(page).getByRole('button', { name: 'Send test' }).click();
	await expect(details(page).getByText('This address no longer exists.')).toBeVisible();
	await expect(details(page)).toContainText('Failing');
	expect(await axe(page, '.inspector')).toEqual([]);
	await details(page)
		.getByLabel('Webhook URL')
		.fill('https://discord.com/api/webhooks/123456/Token_new1');
	await details(page).getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Address saved.')).toBeVisible();
	await expect(details(page).getByText('This address no longer exists.')).toHaveCount(0);
	await expect(details(page)).toContainText('Discord, discord.com/…new1');
	await page.keyboard.press('Escape');

	// The key of a webhook's signatures is shown once, and can be made anew.
	await page.getByRole('button', { name: 'Add channel' }).click();
	await dialog.locator('label').filter({ hasText: 'Webhook' }).click();
	await dialog.getByLabel('Name').fill('Status page');
	await dialog.getByLabel('Webhook URL').fill('https://status.example.com/hooks/oxarium');
	await dialog.getByRole('button', { name: 'Add channel' }).click();
	const key = page.getByRole('dialog', { name: 'Signing key' });
	await expect(key.getByLabel('Signing key')).toHaveText(/whsec_/);
	await expect(key.getByRole('button', { name: 'Done' })).toBeFocused();
	expect(await axe(page, '[role=dialog]')).toEqual([]);
	await key.getByRole('button', { name: 'Done' }).click();
	await expect(details(page).getByRole('heading', { name: 'Status page' })).toBeVisible();
	await expect(page.getByText(/whsec_/)).toHaveCount(0);
	await details(page).getByRole('button', { name: 'New key' }).click();
	await page
		.getByRole('alertdialog', { name: 'Make a new signing key?' })
		.getByRole('button', { name: 'New key' })
		.click();
	await expect(details(page).getByLabel('Signing key')).toHaveText(/whsec_/);
	await page.keyboard.press('Escape');

	// How full a server's disk may become.
	await tabs(page).getByRole('link', { name: 'Rules' }).click();
	const disk = page.getByLabel('Used disk, in percent');
	await expect(disk).toHaveValue('85');
	await disk.fill('99');
	await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
	await disk.fill('90');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Rule saved.')).toBeVisible();
	expect(problems).toEqual([]);
});

for (const [locale, theme, width] of [
	['en', 'light', 1440],
	['id', 'dark', 1440],
	['id', 'light', 390]
] as const)
	test(`pictures of the alert channels, ${locale} ${theme} ${width}`, async ({ page }) => {
		test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
		await page.setViewportSize({ width, height: 900 });
		await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
		await page.addInitScript(
			([theme, locale]) => {
				localStorage.setItem('theme', theme);
				localStorage.setItem('locale', locale);
			},
			[theme, locale]
		);
		const add = words(locale).alert_channel_add!;
		const shot = async (name: string) => {
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${DIR}/alerts-${name}-${locale}-${theme}-${width}.png` });
		};
		await page.goto('/?mock=demo');
		await expect(page).toHaveURL(/\/w\/acme$/);
		await page.goto('/w/acme/alerts/rules');
		await expect(page.getByTestId('alert-rules').getByRole('listitem')).toHaveCount(12);
		await shot('rules');
		await page.goto('/w/acme/alerts/channels');
		const channels = page.getByTestId('alert-channels').getByRole('listitem');
		await expect(channels).toHaveCount(3);
		await shot('channels');

		const dialog = page.getByRole('dialog', { name: add });
		const choose = (type: string) =>
			dialog.locator('label').filter({ has: page.locator(`input[value=${type}]`) });
		await page.getByRole('button', { name: add }).click();
		await choose('discord').click();
		await dialog.locator('#channel-url').fill('https://discord.com/channels/1/2');
		await dialog.getByRole('button', { name: add }).click();
		await expect(dialog.locator('#channel-url')).toHaveAttribute('aria-invalid', 'true');
		await shot('add');
		await dialog.locator('#channel-url').fill('https://discord.com/api/webhooks/123/Token_gone');
		await dialog.getByRole('button', { name: add }).click();
		const panel = page.locator('.inspector');
		await expect(panel).toBeVisible();
		await panel.getByRole('button', { name: words(locale).alert_test_send! }).click();
		await expect(panel.locator('.text-danger-text').first()).toBeVisible();
		await page.locator('[data-sonner-toast]').first().waitFor({ state: 'visible' });
		await shot('gone');
		await page.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);

		await page.getByRole('button', { name: add }).click();
		await choose('webhook').click();
		await dialog.locator('#channel-url').fill('https://status.example.com/hooks/oxarium');
		await dialog.getByRole('button', { name: add }).click();
		await expect(page.getByText(/^whsec_/).first()).toBeVisible();
		await shot('key');
	});
