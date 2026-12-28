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

test('several apps in one repository: which ones run is one question', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	const dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('https://github.com/acme/monorepo');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	const first = build(page, 1);
	const apps = first.getByRole('group', { name: 'Which apps should run?' });
	const web = apps.getByRole('checkbox', { name: /^web/ });
	const deploy = first.getByRole('button', { name: 'Deploy', exact: true });
	await expect(web).toBeChecked({ timeout: 20_000 });
	await expect(apps.getByRole('checkbox')).toHaveCount(3);
	await expect(apps).toContainText('apps/web');
	// It is a question, and no failure that somebody has to look into.
	await expect(first.getByRole('alert')).toHaveCount(0);
	await expect(first.getByRole('link', { name: 'Project settings' })).toHaveCount(0);
	expect(await axe(page)).toEqual([]);

	await web.click();
	await expect(deploy).toBeDisabled();
	await web.click();
	await apps.getByText('mailer', { exact: true }).click();
	await deploy.click();
	await expect(build(page, 2)).toBeVisible();
	await expect(live(page)).toBeVisible({ timeout: 40_000 });
	await page.goto(`${new URL(page.url()).pathname}/env/production/compute/services`);
	const services = page.getByRole('main');
	await expect(services.getByText('mailer', { exact: true }).first()).toBeVisible();
	await expect(services.getByText('web', { exact: true }).first()).toBeVisible();

	// The third one stands below them, to follow later.
	const left = page.getByTestId('app-found');
	await expect(left).toHaveCount(1);
	await expect(left).toContainText('apps/docs');
	expect(await axe(page)).toEqual([]);
	await left.getByRole('button', { name: 'Add: docs' }).click();
	await expect(page.getByText('Deployment #3 started.')).toBeVisible();
	await expect(left).toHaveCount(0);
	await expect(services.getByText('docs', { exact: true })).toBeVisible({ timeout: 40_000 });
	expect(problems).toEqual([]);
});

test('a compose file in the repository: everything in it runs with one press', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	const dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('https://github.com/acme/voting-app');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	const first = build(page, 1);
	const question = first.getByRole('group', { name: 'What should run?' });
	const whole = question.getByRole('radio', { name: /^Everything in docker-compose\.yml/ });
	const deploy = first.getByRole('button', { name: 'Deploy', exact: true });
	await expect(whole).toBeChecked({ timeout: 20_000 });
	await expect(question).toContainText('vote, result, worker, redis, db');
	await expect(question.getByRole('checkbox')).toHaveCount(0);
	// It asks nothing, and what is done differently waits closed.
	const file = first.getByTestId('file-questions');
	await expect(file.getByText(/^Done differently/)).toBeVisible();
	await expect(file.getByRole('textbox')).toHaveCount(0);
	expect(await axe(page)).toEqual([]);

	await question.getByText('Only some of the apps').click();
	await expect(question.getByRole('checkbox')).toHaveCount(3);
	await expect(question.getByRole('checkbox', { name: /^result/ })).toBeChecked();
	await expect(file).toHaveCount(0);
	expect(await axe(page)).toEqual([]);
	await whole.click();
	await expect(question.getByRole('checkbox')).toHaveCount(0);
	await deploy.click();

	// Built, it is an app like every other, and its file is changed where it lies.
	await expect(page.getByTestId('app-installing')).toBeVisible({ timeout: 40_000 });
	const card = page.getByTestId('app-card');
	await expect(card).toContainText('docker-compose.yml', { timeout: 60_000 });
	await expect(page.getByRole('link', { name: 'Change the file' })).toHaveCount(0);
	expect(await axe(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test('a compose file that asks for something, and one that wants too much', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	let dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('https://github.com/acme/full-stack');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	const first = build(page, 1);
	const file = page.getByTestId('file-questions');
	const deploy = first.getByRole('button', { name: 'Deploy', exact: true });
	const email = file.getByLabel('The e-mail address of the first account');
	await expect(email).toBeVisible({ timeout: 20_000 });
	expect(await axe(page)).toEqual([]);

	// What is missing is said at its field, and nothing is sent.
	await deploy.click();
	await expect(file.getByText('Required.')).toHaveCount(2);
	await email.fill('rani@example.com');
	await file.getByLabel('Its password').fill('correct horse');
	// What its documents have people run by hand is there already, and can be another command.
	const before = file.getByLabel('Run before backend starts');
	await expect(before).toHaveValue('bash scripts/prestart.sh');
	await before.fill('exit 1');
	await deploy.click();
	const why = page.getByRole('alert').filter({ hasText: 'The release command failed' });
	await expect(why).toBeVisible({ timeout: 60_000 });
	await expect(before).toHaveValue('exit 1');
	expect(await axe(page)).toEqual([]);
	await before.fill('');
	await expect(before).toHaveAttribute('placeholder', 'Nothing runs');
	await page.getByRole('button', { name: 'Save and try again' }).click();
	const card = page.getByTestId('app-card');
	await expect(card).toContainText('compose.yml', { timeout: 90_000 });

	dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('https://github.com/acme/homelab');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	const other = build(page, 1);
	await expect(other.getByTestId('app-errors')).toContainText('Docker socket', { timeout: 20_000 });
	await expect(other.getByRole('button', { name: 'Try again' })).toBeEnabled();
	await expect(other.getByRole('button', { name: 'Deploy', exact: true })).toHaveCount(0);
	expect(await axe(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test('a project gets its database and its keys, and the rest is one click away', async ({
	page
}) => {
	test.slow();
	const problems = watch(page);
	const dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('https://gitlab.com/acme/laravel-shop');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(live(page)).toContainText('Start with the first page', { timeout: 40_000 });
	const project = new URL(page.url()).pathname;
	await expect(page.getByTestId('today-suggested')).toContainText('Suggested variables: 3');
	expect(await axe(page)).toEqual([]);

	// What it made stands with the deployment.
	await page.goto(`${project}/env/production/compute/deployments`);
	await page.getByRole('link', { name: 'Start with the first page' }).first().click();
	const made = page.getByTestId('deployment-made');
	await expect(made).toContainText('Database');
	await expect(made).toContainText('APP_KEY');
	await expect(page.getByTestId('deployment-address')).toContainText('APP_URL');
	expect(await axe(page)).toEqual([]);

	// The example's names wait beside the variables: a click brings the name, never a value.
	await page.goto(`${project}/env/production/variables`);
	const suggested = page.getByTestId('variables-suggested');
	await expect(suggested.getByRole('listitem')).toHaveCount(3);
	await suggested.getByRole('button', { name: 'Add: MAIL_HOST' }).click();
	const sheet = page.getByRole('dialog');
	await expect(sheet.getByLabel('Key')).toHaveValue('MAIL_HOST');
	await expect(sheet.getByLabel('Value')).toHaveValue('');
	await expect(sheet.getByLabel('Value')).toHaveAttribute('placeholder', 'smtp.example.com');
	await expect(sheet.getByRole('checkbox', { name: 'Available while building' })).not.toBeChecked();
	expect(await axe(page)).toEqual([]);
	await sheet.getByLabel('Value').fill('smtp.example.com');
	await sheet.getByRole('button', { name: 'Save' }).click();
	await expect(suggested.getByRole('listitem')).toHaveCount(2);

	// Redis: named where the services stand, added in the dialog that all add-ons have.
	await page.goto(project);
	const wanted = page.getByTestId('addon-wanted');
	await expect(wanted).toContainText('Redis');
	await wanted.getByRole('link').click();
	const add = page.getByRole('dialog', { name: 'Add Redis' });
	await add.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(add).toHaveCount(0);
	await page.goto(`${project}/env/production/compute/services`);
	await expect(page.getByTestId('addons')).toContainText('redis');
	await expect(wanted).toHaveCount(0);

	// What the code calls the parts of its address: beside its own variable, and one can go again.
	await page.getByTestId('addons').getByRole('link', { name: 'redis' }).click();
	const given = page.getByTestId('addon-variables');
	await expect(given).toContainText('REDIS_HOST');
	await page.getByRole('button', { name: 'Rename' }).click();
	const names = page.getByRole('dialog', { name: 'Rename the variables' });
	await expect(names.getByRole('button', { name: 'Save' })).toBeDisabled();
	await names.getByRole('button', { name: 'Remove: REDIS_PORT' }).click();
	expect(await axe(page)).toEqual([]);
	await names.getByRole('button', { name: 'Save' }).click();
	await expect(names).toHaveCount(0);
	await expect(given).toContainText('REDIS_HOST');
	await expect(given).not.toContainText('REDIS_PORT');
	expect(problems).toEqual([]);
});

test('a build that missed a variable shows which, and begins again with it', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	const dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('https://gitlab.com/acme/checkout');
	await dialog.getByLabel('Name').fill('Tickets');
	await dialog.getByText('Variables', { exact: true }).click();
	await dialog.getByLabel('Variables, one KEY=value per line').fill('STRIPE_SECRET_KEY=sk_test_1');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	const first = build(page, 1);
	await expect(first.getByRole('alert')).toContainText('STRIPE_SECRET_KEY is not set', {
		timeout: 30_000
	});
	const seen = first.getByRole('checkbox', { name: 'STRIPE_SECRET_KEY' });
	await expect(seen).toBeChecked();
	expect(await axe(page)).toEqual([]);
	// Nothing to change is a plain second try.
	await seen.uncheck();
	await expect(first.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
	await seen.check();
	await first.getByRole('button', { name: 'Save and try again' }).click();
	await expect(build(page, 2)).toBeVisible();
	await expect(live(page)).toBeVisible({ timeout: 40_000 });
	await page.goto(`${new URL(page.url()).pathname}/env/production/variables`);
	const row = page.getByTestId('variables-list').getByRole('listitem');
	await expect(row.filter({ hasText: 'STRIPE_SECRET_KEY' })).toContainText('in builds');
	await expect(page.locator('body')).not.toContainText('sk_test_1');
	expect(problems).toEqual([]);
});

test('an app that does not start asks for what its example lists', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	const dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('https://gitlab.com/acme/mailer');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	const first = build(page, 1);
	await expect(first.getByRole('alert')).toContainText('RESEND_API_KEY is required', {
		timeout: 40_000
	});
	await expect(first.getByLabel('MAIL_FROM')).toHaveAttribute('placeholder', 'hello@example.com');
	// It waits for somebody, and nothing ran before it.
	await expect(page.getByTestId('today-calm')).toHaveCount(0);
	expect(await axe(page)).toEqual([]);
	await first.getByLabel('RESEND_API_KEY').fill('re_1');
	await first.getByRole('button', { name: 'Save and try again' }).click();
	await expect(live(page)).toBeVisible({ timeout: 40_000 });
	expect(problems).toEqual([]);
});

test('an app that listens on another port gets that one with one press', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	const dialog = await begin(page);
	await dialog.getByLabel('Repository address').fill('https://gitlab.com/acme/kiosk');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	const first = build(page, 1);
	await expect(first.getByRole('alert')).toContainText('but on 3000', { timeout: 40_000 });
	expect(await axe(page)).toEqual([]);
	await first.getByRole('button', { name: 'Use port 3000' }).click();
	await expect(live(page)).toBeVisible({ timeout: 40_000 });
	expect(problems).toEqual([]);
});

test('a server that cannot build says why where a repository would be chosen', async ({ page }) => {
	const problems = watch(page);
	const why = 'Building from Git needs a server with 2 GB of memory.';
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-git', 'too_small'));
	await page.goto('/w/acme/projects');
	await page.getByRole('button', { name: 'Create project' }).click();
	const dialog = page.getByRole('dialog', { name: 'Create project' });
	await expect(dialog.getByRole('radio', { name: 'Git repository' })).toBeDisabled();
	await expect(dialog.getByRole('radio', { name: 'Your computer' })).toBeChecked();
	await expect(dialog.getByText(why)).toBeVisible();
	expect(await axe(page)).toEqual([]);
	await dialog.getByLabel('Name').fill('Small');
	await dialog.getByRole('button', { name: 'Create project' }).click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);

	// The same where a deployment begins by hand: what is left are images from elsewhere.
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await page.waitForURL(/\/p\/[^/]+$/);
	await page.goto(`${new URL(page.url()).pathname}/env/production/compute`);
	await page.getByRole('main').getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(page.getByRole('dialog').getByText(why)).toBeVisible();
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
