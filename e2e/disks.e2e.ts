import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The disks of a project's own services: the one that a first deployment makes for code that keeps
// its data in a file, the one that somebody is asked for, folders set by hand, and disks that went
// with a lost server.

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

const nav = (page: Page) => page.getByRole('navigation', { name: 'Project navigation' });
const disks = (page: Page) => page.getByTestId('disks').getByRole('listitem');
const rows = (page: Page) => page.getByRole('list', { name: 'Deployments' }).locator('> li');

/** A project from a repository's address, once its first deployment is live. Gives its path. */
async function live(page: Page, address: string): Promise<string> {
	await page.goto('/w/acme/projects');
	await page.getByRole('button', { name: 'Create project' }).click();
	const dialog = page.getByRole('dialog', { name: 'Create project' });
	await dialog.getByText('Address', { exact: true }).click();
	await dialog.getByLabel('Repository address').fill(`https://gitlab.com/acme/${address}`);
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(page.getByTestId('today-deploy')).toBeVisible({ timeout: 40_000 });
	return new URL(page.url()).pathname;
}

/** Asks for one more deployment of the same branch. Ends on the list of them. */
async function deploy(page: Page, project: string): Promise<void> {
	await page.goto(`${project}/env/production/compute/services`);
	await page.getByRole('button', { name: 'Deploy', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Deploy to production' });
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(page).toHaveURL(/\/compute\/deployments$/);
}

/** The same, until it is live. */
async function again(page: Page, project: string): Promise<void> {
	await deploy(page, project);
	await expect(rows(page).first()).toContainText('Live', { timeout: 40_000 });
}

test('data in a file gets a disk with the first deployment, and backups with it', async ({
	page
}) => {
	test.slow();
	const problems = watch(page);
	const project = await live(page, 'sqlite-notes');
	// There is nothing to ask about.
	await expect(page.getByTestId('file-beside')).toHaveCount(0);

	await page.goto(`${project}/env/production/compute/services`);
	await expect(disks(page)).toHaveCount(1);
	await expect(disks(page)).toContainText('web/data');
	await expect(disks(page)).toContainText('/data');
	await expect(disks(page).getByRole('button')).toHaveCount(0);
	expect(await axe(page)).toEqual([]);

	await page.goto(`${project}/env/production/compute/deployments`);
	await rows(page).first().getByRole('link').click();
	await expect(page.getByTestId('deployment-made')).toContainText('Disk /data');
	await expect(page.getByTestId('deployment-made')).toContainText('SQLITE_FILE');

	// Its backups stand in the navigation, as an app's do.
	await nav(page).getByRole('link', { name: 'Backups' }).click();
	await expect(page.getByTestId('app-backup-settings')).toContainText('web/data');
	await page.getByRole('button', { name: 'Back up now' }).click();
	const backup = page.getByTestId('app-backup');
	await expect(backup.getByRole('button', { name: /^Restore to/ })).toBeVisible({
		timeout: 20_000
	});
	expect(await axe(page)).toEqual([]);
	await backup.getByRole('button', { name: /^Restore to/ }).click();
	const dialog = page.getByRole('dialog', { name: 'Restore sqlite-notes?' });
	await dialog.getByRole('button', { name: 'Restore' }).click();
	await expect(page.getByTestId('app-restore')).toContainText('Restoring');
	await expect(page.getByTestId('app-restored')).toBeVisible({ timeout: 40_000 });
	expect(problems).toEqual([]);
});

test('a file that came later is kept with one step', async ({ page }) => {
	test.setTimeout(150_000);
	const problems = watch(page);
	const project = await live(page, 'sqlite-later');
	await expect(nav(page).getByRole('link', { name: 'Backups' })).toHaveCount(0);
	await again(page, project);
	await page.goto(project);
	const beside = page.getByTestId('file-beside');
	await expect(beside).toContainText('web keeps its data in a file beside the code.');
	await expect(page.getByTestId('today-calm')).toHaveCount(0);
	expect(await axe(page)).toEqual([]);
	await beside.getByRole('button', { name: 'Keep on a disk' }).click();
	const question = page.getByRole('alertdialog', { name: 'Keep the data of web on a disk?' });
	await expect(question).toContainText('/data');
	expect(await axe(page)).toEqual([]);
	await question.getByRole('button', { name: 'Deploy again' }).click();

	// The deployment that brings the disk is the one that is looked at now.
	await expect(page).toHaveURL(/\/compute\/deployments\?open=/);
	await expect(rows(page).first()).toContainText('#3');
	await expect(rows(page).first()).toContainText('Live', { timeout: 40_000 });
	await expect(page.getByTestId('file-beside')).toHaveCount(0);
	await page.goto(`${project}/env/production/compute/services`);
	await expect(disks(page)).toContainText('web/data');
	await expect(nav(page).getByRole('link', { name: 'Backups' })).toBeVisible();
	await page.goto(`${project}/env/production/variables`);
	await expect(page.getByTestId('variables-list')).toContainText('SQLITE_FILE');
	expect(problems).toEqual([]);
});

test('folders of a service by hand: a wrong one, a new one, and one that goes', async ({
	page
}) => {
	test.setTimeout(150_000);
	const problems = watch(page);
	const project = await live(page, 'sqlite-inside');
	// Only the code knows where the file is: somebody names its folder.
	await page.getByTestId('file-beside').getByRole('button', { name: 'Add disk' }).click();
	const settings = page.getByRole('dialog', { name: 'Edit web' });
	await settings.getByRole('button', { name: 'Add disk' }).click();
	const folder = settings.getByLabel('Disk 1: folder');
	await expect(folder).toBeFocused();
	await folder.fill('/etc');
	await settings.getByRole('button', { name: 'Save' }).click();
	await expect(settings.getByText('Use a folder of its own, such as /data.')).toBeVisible();
	await expect(folder).toBeFocused();
	expect(await axe(page)).toEqual([]);
	await folder.fill('/app/Files');
	await expect(settings.getByText('Use a folder of its own')).toHaveCount(0);
	await settings.getByRole('button', { name: 'Save' }).click();
	await expect(settings).toHaveCount(0);
	await again(page, project);
	await page.goto(`${project}/env/production/compute/services`);
	await expect(disks(page)).toContainText('web/files');
	await expect(disks(page)).toContainText('/app/Files');

	// Out of the settings it stays, until its name is typed.
	await page.getByRole('button', { name: 'Actions: web' }).click();
	await page.getByRole('menuitem', { name: 'Settings' }).click();
	await expect(folder).toHaveValue('/app/Files');
	await settings.getByRole('button', { name: 'Remove: /app/Files' }).click();
	await expect(folder).toHaveCount(0);
	await settings.getByRole('button', { name: 'Save' }).click();
	await expect(settings).toHaveCount(0);
	await deploy(page, project);
	// Whoever looks at the services meanwhile sees it by itself.
	await page.goto(`${project}/env/production/compute/services`);
	await expect(disks(page)).toContainText('no longer used', { timeout: 40_000 });
	expect(await axe(page)).toEqual([]);
	await disks(page).getByRole('button', { name: 'Delete: web/files' }).click();
	const sure = page.getByRole('dialog', { name: 'Delete the disk web/files?' });
	await sure.getByRole('textbox').fill('web/files');
	await sure.getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByTestId('disks')).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('disks that went with a lost server: the service waits for somebody', async ({ page }) => {
	test.setTimeout(120_000);
	const problems = watch(page);
	const project = await live(page, 'sqlite-notes');
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-disks-lost', '1'));
	await page.goto(`${project}/env/production/compute/services`);
	const lost = page.getByTestId('app-disks-lost');
	await expect(lost).toBeVisible();
	await expect(disks(page)).toContainText('on the lost server');
	expect(await axe(page)).toEqual([]);

	// Without a backup a new deployment cannot bring them back, and says how to go on.
	await page.getByRole('button', { name: 'Deploy', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Deploy to production' });
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(rows(page).first()).toContainText('Failed', { timeout: 40_000 });
	await rows(page).first().getByRole('link').click();
	await page.getByRole('button', { name: 'Start empty' }).click();
	const sure = page.getByRole('alertdialog', { name: 'Start sqlite-notes with empty disks?' });
	await expect(sure).toContainText('without the data that was on them');
	expect(await axe(page)).toEqual([]);
	await sure.getByRole('button', { name: 'Start empty' }).click();
	await expect(rows(page).first()).toContainText('#3');
	await expect(rows(page).first()).toContainText('Live', { timeout: 40_000 });
	await page.goto(`${project}/env/production/compute/services`);
	await expect(disks(page)).toHaveCount(1);
	await expect(lost).toHaveCount(0);
	await expect(disks(page)).not.toContainText('on the lost server');
	expect(problems).toEqual([]);
});
