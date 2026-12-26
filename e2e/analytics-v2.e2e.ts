import { expect, test, type Page } from '@playwright/test';
import { DEMO_CLOUD } from './screens';

/**
 * Analytics v2 (Meta.features analytics_v2) against the mock: overview with filters, the
 * explorer, funnels, retention, paths, the SQL console with its limits, the shard map, and the
 * page while oxa-analytics is unreachable.
 */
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

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
		document.addEventListener('securitypolicyviolation', (event) => {
			console.error(`Content Security Policy violation: ${event.violatedDirective}`);
		});
	});
});

/** Signs in to the demo (Rani: owner) and returns the Storefront project's path. */
async function storefront(page: Page, start = '/?mock=demo'): Promise<string> {
	await page.goto(start);
	// Signing in to the demo builds its data: slower on a busy machine.
	await expect(page).toHaveURL(/\/w\/acme$/, { timeout: 15_000 });
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	return new URL(page.url()).pathname;
}

test('analytics v2: overview totals, a filter from a ranked row scopes everything', async ({
	page
}) => {
	const problems = watch(page);
	const project = await storefront(page);
	await page
		.getByRole('navigation', { name: 'Project navigation' })
		.getByRole('link', { name: 'Analytics' })
		.click();
	await expect(page).toHaveURL(new RegExp(`${project}/analytics$`));
	const totals = page.getByTestId('analytics-totals');
	await expect(totals).toContainText('Visitors');
	const before = await totals.innerText();

	// A row of a ranked list filters by its value: a chip appears and the totals change.
	await page.getByRole('button', { name: 'Show only /pricing' }).first().click();
	const chip = page.getByTestId('analytics-filter');
	await expect(chip).toContainText('/pricing');
	await expect(totals).not.toHaveText(before);

	// The scope follows to the other sections, and goes when removed.
	await page.getByRole('link', { name: 'Explore' }).first().click();
	await expect(page.getByTestId('analytics-filter')).toContainText('/pricing');
	await page.getByRole('button', { name: /Remove filter/ }).click();
	await expect(page.getByTestId('analytics-filter')).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('analytics without oxa-analytics: the overview and realtime, and nothing that cannot answer', async ({
	page
}) => {
	const problems = watch(page);
	await page.addInitScript(() => sessionStorage.setItem('oxarium-mock-analytics-v2', 'embedded'));
	const project = await storefront(page);
	// The workspace's home announces no funnels, retention or SQL.
	await page.goto('/w/acme');
	await expect(page.locator('#overview-projects')).toBeVisible();
	await expect(page.getByTestId('notice-analytics-v2')).toHaveCount(0);

	await page.goto(`${project}/analytics`);
	await expect(page.getByTestId('analytics-totals')).toContainText('Visitors');
	await expect(page.getByRole('link', { name: 'Realtime' }).first()).toBeVisible();
	for (const name of ['Explore', 'Funnels', 'Retention', 'Paths', 'SQL'])
		await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
	// The whole period only: comparing works, filtering is not offered, and neither are countries.
	await expect(page.getByLabel('Compare with the period before')).toBeChecked();
	await page.getByLabel('Compare with the period before').uncheck();
	await expect(page.getByTestId('analytics-totals')).toContainText('Visitors');
	await expect(page.getByTestId('analytics-scope')).toHaveCount(0);
	await expect(page.getByRole('button', { name: /^Show only/ })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Countries' })).toHaveCount(0);

	await page.goto(`${project}/analytics/realtime`);
	await expect(page.getByTestId('analytics-realtime')).toBeVisible();
	// An old link to a page that this server cannot fill says why.
	await page.goto(`${project}/analytics/explore`);
	await expect(page.getByText('Explore needs the full analytics service')).toBeVisible();
	expect(problems).toEqual([]);
});

test('analytics v2: explorer adds a measure and a breakdown', async ({ page }) => {
	const problems = watch(page);
	const project = await storefront(page);
	await page.goto(`${project}/analytics/explore`);
	const rows = page.getByTestId('explore-rows');
	await expect(rows).toBeVisible();
	await page.getByRole('combobox', { name: 'Add a measure' }).selectOption({ label: 'Sessions' });
	await expect(page.getByTestId('explore-metric').filter({ hasText: 'Sessions' })).toBeVisible();
	await expect(rows.getByRole('columnheader', { name: 'Sessions' })).toBeVisible();
	await page.getByRole('combobox', { name: 'Add a breakdown' }).selectOption({ label: 'Country' });
	await expect(rows.getByRole('columnheader', { name: 'Country' })).toBeVisible();
	expect(problems).toEqual([]);
});

test('analytics v2: funnel, retention and paths answer', async ({ page }) => {
	const problems = watch(page);
	const project = await storefront(page);

	await page.goto(`${project}/analytics/funnels`);
	await page.getByRole('button', { name: 'Show funnel' }).click();
	const steps = page.getByTestId('funnel-steps');
	await expect(steps).toContainText('100%');
	await expect(steps).toContainText('of the step before');

	await page.goto(`${project}/analytics/retention`);
	await page.getByRole('button', { name: 'Show retention' }).click();
	await expect(page.getByTestId('retention-grid')).toContainText('100%');

	await page.goto(`${project}/analytics/paths`);
	await page.getByRole('button', { name: 'Show paths' }).click();
	await expect(page.getByTestId('paths-sankey')).toBeVisible();
	expect(problems).toEqual([]);
});

test('analytics v2: the SQL console shows its limits and says why a query was refused', async ({
	page
}) => {
	const problems = watch(page);
	const project = await storefront(page);
	await page.goto(`${project}/analytics/sql`);
	const limits = page.getByTestId('sql-limits');
	await expect(limits).toContainText('One SELECT over events');
	await expect(limits).toContainText('10,000 rows');
	await page.getByRole('button', { name: 'Run' }).click();
	await expect(page.getByTestId('sql-summary')).toContainText('rows in');

	const editor = page.getByRole('textbox', { name: 'SQL statement' });
	await editor.fill('DELETE FROM events');
	await page.getByRole('button', { name: 'Run' }).click();
	await expect(page.getByText('Only a single SELECT can run here')).toBeVisible();
	expect(problems).toEqual([]);
});

test('analytics v2: shard map registers, pins again, drains and moves', async ({ page }) => {
	const problems = watch(page);
	// Shards are placed by the hosted cloud's operators.
	const project = await storefront(page, DEMO_CLOUD);
	await page.goto('/servers/analytics');
	const shards = page.getByTestId('analytics-shards');
	await expect(shards.getByTestId('analytics-shard')).toHaveCount(3);
	// TLS shards show the first 16 characters of their pin; the whole pin is the tooltip.
	await expect(shards.getByTestId('shard-pin').first()).toHaveAttribute('title', /^[0-9a-f]{64}$/);
	await expect(shards).toContainText('Held until checked');

	// Register: plain http off loopback is refused here; nothing answering is the address's fault.
	await page.getByRole('button', { name: 'Register shard' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Name').fill('jkt-1');
	await dialog.getByLabel('Address').fill('http://10.0.9.1:7300');
	await dialog.getByRole('button', { name: 'Register shard' }).click();
	await expect(dialog.getByText('https://host:port, unix:/path')).toBeVisible();
	await dialog.getByLabel('Address').fill('https://nothing.internal:7300');
	await dialog.getByRole('button', { name: 'Register shard' }).click();
	await expect(dialog.getByText('Nothing answered there with TLS')).toBeVisible();
	await dialog.getByLabel('Address').fill('https://10.0.9.1:7300');
	await dialog.getByRole('button', { name: 'Register shard' }).click();
	await expect(dialog.getByText('Shard registered')).toBeVisible();
	await dialog.getByRole('button', { name: 'Done' }).click();
	await expect(shards.getByTestId('analytics-shard')).toHaveCount(4);

	// Pin again: the old and the new pin side by side.
	await page.getByRole('button', { name: 'Actions: sgp-2' }).click();
	await page.getByRole('menuitem', { name: 'Pin certificate again' }).click();
	const repin = page.getByRole('dialog');
	const old = await repin.getByTestId('pin-before').innerText();
	await repin.getByRole('button', { name: 'Pin certificate again' }).click();
	await expect(repin.getByText('sgp-2 is pinned again')).toBeVisible();
	await expect(repin.getByTestId('pin-before')).toHaveText(old);
	await expect(repin.getByTestId('pin-after')).not.toHaveText(old);
	await repin.getByRole('button', { name: 'Done' }).click();

	// Drain: its environments go to the others.
	await page.getByRole('button', { name: 'Actions: sgp-2' }).click();
	await page.getByRole('menuitem', { name: 'Drain' }).click();
	await expect(shards.getByTestId('analytics-shard').filter({ hasText: 'sgp-2' })).toContainText(
		'Draining'
	);

	// Move: an environment's placement, then its phase until it lands.
	// The project's segment of its path is its id.
	const projectId = project.split('/').pop()!;
	const env = await page.evaluate(async (id) => {
		const answer = (await (await fetch(`/v1/projects/${id}/environments`)).json()) as {
			data: { id: string; kind: string }[];
		};
		return answer.data.find((e) => e.kind === 'production')!.id;
	}, projectId);
	await page.getByLabel('Environment ID').fill(env);
	await page.getByRole('button', { name: 'Look up' }).click();
	const placement = page.getByTestId('analytics-placement');
	await expect(placement).toContainText('local');
	const move = page.getByRole('region', { name: 'Move an environment' });
	await move.getByRole('combobox', { name: 'Move to…' }).selectOption({ label: 'jkt-1' });
	await move.getByRole('button', { name: 'Move', exact: true }).click();
	await expect(placement).toContainText('Moving to jkt-1');
	await expect(placement).toContainText('jkt-1', { timeout: 10_000 });
	await expect(placement).not.toContainText('Moving to', { timeout: 10_000 });
	expect(problems).toEqual([]);
});

test('analytics v2: while oxa-analytics is unreachable the page says so and v1 stays off', async ({
	page
}) => {
	await page.addInitScript(() => sessionStorage.setItem('oxarium-mock-analytics-v2', 'down'));
	const project = await storefront(page);
	await page.goto(`${project}/analytics`);
	// It asks twice more first, as long after the last time as the answer says: five seconds.
	await expect(page.getByRole('alert').or(page.getByRole('status')).first()).toBeVisible({
		timeout: 20_000
	});
	await expect(page.getByTestId('analytics-totals')).toHaveCount(0);
});
