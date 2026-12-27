import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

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

/** WCAG 2.2 AA violations of what is on screen now. */
async function axe(page: Page): Promise<string[]> {
	const result = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	return result.violations.flatMap((one) =>
		one.nodes.map((node) => `${one.id}: ${node.target.join(' ')}`)
	);
}

test.use({ reducedMotion: 'reduce' });
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
});

/** The new-project dialog at the field for a repository's address. */
async function begin(page: Page) {
	await page.goto('/w/acme/projects');
	await page.getByRole('button', { name: 'Create project' }).click();
	const dialog = page.getByRole('dialog', { name: 'Create project' });
	await expect(dialog.getByRole('radio', { name: 'Git repository' })).toBeChecked();
	// The demo's workspace has the GitHub App too, and that comes first there.
	await dialog.getByText('Address', { exact: true }).click();
	return dialog;
}
const build = (page: Page, number: number) =>
	page.getByRole('region', { name: new RegExp(`^Deployment #${number}\\b`) });
const live = (page: Page) => page.getByTestId('today-deploy');

test('from a public repository: its address, the first build, live, then every push', async ({
	page
}) => {
	test.slow();
	const problems = watch(page);
	const dialog = await begin(page);
	const deploy = dialog.getByRole('button', { name: 'Deploy', exact: true });
	const address = dialog.getByLabel('Repository address');

	// What is missing or wrong is said before anything is made.
	await deploy.click();
	await expect(dialog.getByText('Required.')).toHaveCount(2);
	await expect(address).toBeFocused();
	// The name that comes with the address is an answer too.
	await address.fill('https://gitlab.com/acme/other');
	await expect(dialog.getByText('Required.')).toHaveCount(0);
	await address.fill('http://gitlab.com/acme/landing');
	await deploy.click();
	await expect(dialog.getByText('Use an address like')).toBeVisible();
	await address.fill('https://gitlab.com/acme/landing.git');
	await expect(dialog.getByLabel('Name')).toHaveValue('landing');
	await dialog.getByText('Variables', { exact: true }).click();
	const variables = dialog.getByLabel('Variables, one KEY=value per line');
	await variables.fill('API_URL=https://api.example.com\nwhat is this');
	await deploy.click();
	await expect(dialog.getByText('Line 2 is not KEY=value.')).toBeVisible();
	expect(await axe(page)).toEqual([]);
	await variables.fill('# from .env\nAPI_URL=https://api.example.com\nexport API_KEY="a b"');
	await deploy.click();

	// The project's page follows the first build: its stages, its output, then the app.
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	const project = new URL(page.url()).pathname;
	const log = page.getByTestId('first-build-log');
	await expect(build(page, 1)).toBeVisible();
	await expect(log).toContainText('Fetching acme/landing');
	await expect(log).toContainText('Installing dependencies', { timeout: 20_000 });
	expect(await axe(page)).toEqual([]);
	await expect(live(page)).toContainText('Start with the first page', { timeout: 40_000 });
	await expect(live(page)).toContainText('main');
	await expect(log).toHaveCount(0);

	// What comes next: the repository's host tells of each push.
	const push = page.getByTestId('git-push');
	await push.getByRole('button', { name: 'Set up' }).click();
	const hook = page.getByRole('dialog', { name: 'Deploy on push' });
	await expect(hook.getByTestId('webhook-url')).toContainText('/webhooks/git/');
	await expect(hook.getByTestId('webhook-secret')).toContainText('oxg_');
	await expect(hook.getByRole('link', { name: 'Open GitLab' })).toHaveAttribute(
		'href',
		'https://gitlab.com/acme/landing/-/hooks'
	);
	expect(await axe(page)).toEqual([]);
	await hook.getByRole('button', { name: 'Done' }).click();
	await expect(hook).toHaveCount(0);

	await page.goto(`${project}/env/production/variables`);
	await expect(page.getByTestId('variables-list')).toContainText('API_KEY');
	await expect(page.getByTestId('variables-list')).toContainText('API_URL');
	expect(problems).toEqual([]);
});

test('from a private repository: its key first, and the settings of the link', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	const dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('git@git.example.com:acme/private-site.git');
	// An SSH address opens with a key: there is nothing to choose.
	await expect(dialog.getByText('Access', { exact: true })).toHaveCount(0);
	await dialog.getByLabel('Name').fill('Our site');
	await dialog.getByRole('button', { name: 'Continue' }).click();

	const card = page.getByRole('region', { name: 'acme/private-site' });
	await expect(card.getByLabel('Deploy key')).toContainText('ssh-ed25519');
	await expect(card.getByRole('link', { name: 'Open git.example.com' })).toHaveAttribute(
		'href',
		'https://git.example.com/acme/private-site'
	);
	expect(await axe(page)).toEqual([]);
	await card.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(build(page, 1)).toBeVisible();
	await expect(live(page)).toBeVisible({ timeout: 40_000 });

	await page
		.getByRole('navigation', { name: 'Project navigation' })
		.getByRole('link', { name: 'Settings' })
		.click();
	const deploys = page.getByRole('region', { name: 'Deploys' });
	await expect(deploys.getByRole('link', { name: 'acme/private-site' })).toBeVisible();
	await expect(deploys).toContainText('main deploys production');
	await expect(deploys).toContainText('Deploy key');
	await expect(deploys).toContainText('SHA256:');
	expect(await axe(page)).toEqual([]);
	await deploys.getByRole('button', { name: 'Forget' }).click();
	await page
		.getByRole('alertdialog', { name: "Forget this server's key?" })
		.getByRole('button', { name: 'Forget' })
		.click();
	await expect(deploys).not.toContainText('SHA256:');

	// Another way in, from the same dialog as for GitHub.
	await deploys.getByRole('button', { name: 'Change' }).click();
	const change = page.getByRole('dialog', { name: 'Connect a repository' });
	const address = change.getByLabel('Repository address');
	await expect(address).toHaveValue('ssh://git@git.example.com/acme/private-site');
	await address.fill('https://git.example.com/acme/private-site');
	await change.getByText('Token', { exact: true }).click();
	await change.getByRole('button', { name: 'Connect', exact: true }).click();
	await expect(change.getByText('Required.')).toBeVisible();
	await change.getByRole('textbox', { name: 'Token' }).fill('s3cret-token');
	await change.getByRole('button', { name: 'Connect', exact: true }).click();
	await expect(change).toHaveCount(0);
	await expect(deploys).toContainText('Token');
	await expect(page.locator('body')).not.toContainText('s3cret-token');
	expect(problems).toEqual([]);
});

test('a first build that fails says why, and what to do about it', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	let dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('github.com/acme/private-shop');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	const first = build(page, 1);
	await expect(first.getByRole('alert')).toContainText('The source could not be fetched', {
		timeout: 20_000
	});
	await expect(first.getByRole('alert')).toContainText('https://github.com');
	await expect(page.getByTestId('today-status')).toContainText('Not deployed');
	expect(await axe(page)).toEqual([]);

	// It is private: the same address gets a key, and the next try goes through.
	await first.getByRole('button', { name: 'It is private: use a key' }).click();
	await expect(first.getByLabel('Deploy key')).toContainText('ssh-ed25519');
	await expect(first.getByRole('link', { name: 'Open GitHub' })).toHaveAttribute(
		'href',
		'https://github.com/acme/private-shop/settings/keys/new'
	);
	await first.getByRole('button', { name: 'Try again' }).click();
	await expect(build(page, 2)).toBeVisible();
	await expect(live(page)).toBeVisible({ timeout: 40_000 });

	// Nothing in it that can be built: the settings say how.
	dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('https://codeberg.org/acme/empty');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(build(page, 1).getByRole('alert')).toContainText(
		'No supported framework was found',
		{
			timeout: 20_000
		}
	);
	await build(page, 1).getByRole('link', { name: 'Project settings' }).click();
	await expect(page).toHaveURL(/\/settings$/);
	expect(problems).toEqual([]);
});

test('a webhook that is in use gets a new secret only after a question', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Search', exact: true }).first().click();
	await page
		.getByRole('navigation', { name: 'Project navigation' })
		.getByRole('link', { name: 'Settings' })
		.click();
	const push = page.getByTestId('git-push');
	await expect(push).toContainText('Last push deployed');
	await push.getByRole('button', { name: 'New secret' }).click();
	const question = page.getByRole('alertdialog', { name: 'Make a new secret?' });
	await question.getByRole('button', { name: 'New secret' }).click();
	const hook = page.getByRole('dialog', { name: 'Deploy on push' });
	await expect(hook.getByTestId('webhook-secret')).toContainText('oxg_');
	await hook.getByRole('button', { name: 'Done' }).click();
	await expect(page.locator('body')).not.toContainText('oxg_');
	expect(problems).toEqual([]);
});
