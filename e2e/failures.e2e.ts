import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AREAS, open } from './screens';
import { totp } from './totp';

/**
 * Every failure a screen can meet, answered as the backend answers it (src/lib/mock/failures.ts):
 * one calm line, one way forward, nothing of the server's own text or codes, and nothing typed
 * is lost. Each state on the four main screens, in both languages; then every screen.
 */
type Locale = 'en' | 'id';
type Words = Record<string, string>;
const words = (locale: Locale): Words =>
	JSON.parse(readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8')) as Words;

const MAIN = (project: string) => [
	project,
	`${project}/env/production/compute`,
	`${project}/env/production/database`,
	`${project}/billing`
];

async function fail(page: Page, state: string | null, scope = 'page') {
	await page.evaluate(
		([state, scope]) => {
			if (state) sessionStorage.setItem('oxarium-mock-fail', state);
			else sessionStorage.removeItem('oxarium-mock-fail');
			sessionStorage.setItem('oxarium-mock-fail-scope', scope!);
		},
		[state, scope]
	);
}

/** The browser reports the connection gone and back; open pages then ask for their data again. */
const flicker = (page: Page) =>
	page.evaluate(() => {
		window.dispatchEvent(new Event('offline'));
		window.dispatchEvent(new Event('online'));
	});

/** Signs in on the panel over a page: password, then the code of the demo owner's authenticator. */
async function signInAgain(page: Page, w: Words) {
	const panel = page.getByTestId('session-panel');
	await panel.locator('input[name="password"]').fill('password1234');
	await panel.getByRole('button', { name: w.login_submit!, exact: true }).click();
	const secret = await page.evaluate(() => {
		const db = JSON.parse(sessionStorage.getItem('oxarium-mock-db')!) as {
			accounts: { email: string; totp_secret: string | null }[];
		};
		return db.accounts.find((account) => account.email === 'rani@example.com')!.totp_secret;
	});
	if (secret) await panel.locator('input[name="code"]').fill(totp(secret).code);
	await expect(panel).toHaveCount(0);
}

/** The backend's own words and codes: none of them may reach the page. */
const SERVER_TEXT =
	/The resource does not exist|not allowed to perform|Authentication is required|try again later|retry after the delay|retry shortly|session is invalid|about:blank|request_id|rate_limited|not_found|forbidden|overloaded|_not_ready|session_expired|\binternal\b|Failed to fetch|TypeError|\bat \w+ \(/;

async function settled(page: Page, path: string) {
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0, {
		timeout: 15_000
	});
}

/** The notices of the page, once it has settled: their line and what can be pressed in each. */
async function notices(page: Page, path: string) {
	await expect(page.locator('main [role="alert"]:visible').first(), path).toBeVisible({
		timeout: 15_000
	});
	await settled(page, path);
	const found = await page.locator('main [role="alert"]:visible').evaluateAll((all) =>
		all.map((el) => ({
			way: el.getAttribute('data-way'),
			line: (el.querySelector('span')?.textContent ?? el.textContent ?? '').trim(),
			ways: [...el.querySelectorAll('button, a')].map((b) => (b.textContent ?? '').trim())
		}))
	);
	expect(await page.locator('body').innerText(), path).not.toMatch(SERVER_TEXT);
	return found;
}

type Expected = {
	way: string;
	line: (w: Words, locale: Locale) => string[];
	press: (w: Words) => string[];
};
const READS: Record<string, Expected> = {
	offline: { way: 'retry', line: (w) => [w.error_network!], press: (w) => [w.action_retry!] },
	'500': { way: 'retry', line: (w) => [w.error_internal!], press: (w) => [w.action_retry!] },
	'503': { way: 'wait', line: (w) => [w.error_overloaded!], press: (w) => [w.action_retry!] },
	'429': {
		way: 'wait',
		line: (w, locale) => [
			w.error_rate_limited_wait!.replace('{wait}', locale === 'en' ? '3 min' : '3 menit')
		],
		press: () => []
	},
	'403': { way: 'ask', line: (w) => [w.error_forbidden!], press: (w) => [w.nav_team!] }
};

for (const locale of ['en', 'id'] as const) {
	for (const [state, expected] of Object.entries(READS)) {
		test(`failures: ${state} on the four main screens (${locale})`, async ({ page }) => {
			test.setTimeout(120_000);
			const w = words(locale);
			const at = await open(page, 'light', locale);
			await fail(page, state);
			for (const path of MAIN(at.project)) {
				await page.goto(path);
				const found = await notices(page, path);
				for (const notice of found) {
					expect(notice.way, path).toBe(expected.way);
					expect(expected.line(w, locale), path).toContain(notice.line);
					expect(notice.ways, path).toEqual(expected.press(w));
				}
			}
		});
	}

	test(`failures: 409 not ready on the four main screens (${locale})`, async ({ page }) => {
		test.setTimeout(120_000);
		const w = words(locale);
		const at = await open(page, 'light', locale);
		await fail(page, '409');
		const lines = [
			w.error_database_not_ready,
			w.error_compute_not_ready,
			w.error_auth_not_ready,
			w.error_billing_not_ready
		];
		for (const path of MAIN(at.project)) {
			await page.goto(path);
			await settled(page, path);
			// A part that is not ready is said as a notice, or as the page's own empty state.
			const main = page.locator('main');
			await expect
				.poll(async () => (await main.innerText()).replace(/\s+/g, ' '), { message: path })
				.toMatch(
					new RegExp(
						[...lines, w.billing_preparing_title, w.billing_sign_in_first_title]
							.filter(Boolean)
							.map((line) => line!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
							.join('|')
					)
				);
			expect(await page.locator('body').innerText(), path).not.toMatch(SERVER_TEXT);
			for (const notice of await page.locator('main [role="alert"]:visible').all()) {
				expect(await notice.locator('button, a').count(), path).toBeLessThanOrEqual(1);
			}
		}
	});

	test(`failures: the session ends on the four main screens (${locale})`, async ({ page }) => {
		test.setTimeout(120_000);
		const w = words(locale);
		const at = await open(page, 'light', locale);
		for (const path of MAIN(at.project)) {
			await fail(page, null);
			await page.goto(path);
			await settled(page, path);
			await fail(page, '401');
			// The next thing the page asks is answered "the session ended".
			await flicker(page);
			const panel = page.getByTestId('session-panel');
			await expect(panel, path).toBeVisible({ timeout: 15_000 });
			await expect(panel.getByRole('heading'), path).toHaveText(w.session_ended_title!);
			expect(await page.locator('body').innerText(), path).not.toMatch(SERVER_TEXT);
			await expect(panel.locator('input[type="email"]'), path).toHaveValue('rani@example.com');
			await fail(page, null);
			await signInAgain(page, w);
			// The same page, with what it shows loaded again and nothing said about a failure.
			expect(new URL(page.url()).pathname, path).toBe(path);
			await settled(page, path);
			await expect(page.locator('main [role="alert"]:visible'), path).toHaveCount(0);
		}
	});
}

test('failures: a wait the server named ends by itself', async ({ page }) => {
	const at = await open(page, 'light', 'en');
	await fail(page, '503');
	await page.goto(at.project);
	await expect(page.locator('main [role="alert"][data-way="wait"]').first()).toBeVisible({
		timeout: 15_000
	});
	// The server is back: nothing is pressed, the page asks again when the wait is over.
	await fail(page, null);
	await expect(page.locator('main [role="alert"]')).toHaveCount(0, { timeout: 10_000 });
	await expect(page.locator('main .rows').first()).toBeVisible();
});

test('failures: offline is said at once and the page comes back with the connection', async ({
	page
}) => {
	const at = await open(page, 'light', 'en');
	await page.goto(at.project);
	await settled(page, at.project);
	await fail(page, 'offline');
	await page.context().setOffline(true);
	// A page that is open asks again now and then; a flicker of the connection makes it ask now.
	await flicker(page);
	// The shell says it for every page, also one that still shows what it last loaded.
	await expect(page.getByTestId('offline')).toHaveText(
		"You're offline. The page updates when the connection is back."
	);
	const notice = page.locator('main [role="alert"][data-way="retry"]').first();
	await expect(notice).toBeVisible({ timeout: 5_000 });
	await expect(notice).toContainText("Can't connect to the server");
	await fail(page, null);
	await page.context().setOffline(false);
	await flicker(page);
	await expect(page.locator('main [role="alert"]')).toHaveCount(0, { timeout: 10_000 });
	await expect(page.getByTestId('offline')).toHaveCount(0);
});

test('failures: something that is gone says so, with a way back', async ({ page }) => {
	const at = await open(page, 'light', 'en');
	// Opened beside its list: the panel says it, Close is the way back.
	for (const path of [
		`${at.project}?open=gone`,
		`${at.project}/env/production/compute/deployments?open=gone`,
		`${at.project}/billing/payments?open=gone`
	]) {
		await page.goto(path);
		const panel = page.getByRole('complementary', { name: 'Details' });
		await expect(panel.locator('[data-way="back"]'), path).toHaveText(
			'Not found. It may have been deleted.'
		);
		await panel.getByRole('button', { name: 'Close' }).click();
		await expect(panel, path).toHaveCount(0);
		expect(new URL(page.url()).search, path).toBe('');
	}
	// A page of its own: one line, and the list it came from.
	for (const [path, line, back] of [
		[`${at.project}/auth/users/gone`, 'This user no longer exists', 'All users'],
		[`${at.workspace}/ledgers/gone`, 'Not found. It may have been deleted.', 'All ledgers']
	] as const) {
		await page.goto(path);
		await expect(page.locator('main'), path).toContainText(line);
		await page.locator('main').getByRole('link', { name: back }).last().click();
		await expect(page, path).toHaveURL(
			new RegExp(`${path.replace(/\/gone$/, '').replace(/\/users$/, '')}$`)
		);
		await expect(page.locator('main h1').first(), path).toBeVisible();
		await expect(page.getByText('Page not found'), path).toHaveCount(0);
	}
});

test('failures: a project deleted while it is open says so on its screens', async ({ page }) => {
	const at = await open(page, 'light', 'en');
	const project = (await page
		.locator('main ul[aria-labelledby="overview-projects"] a')
		.filter({ hasText: 'Checkout' })
		.first()
		.getAttribute('href'))!;
	await page.goto(project);
	// Its Today is open and has loaded: arriving at a deleted project is a wrong address instead.
	await expect(page.locator('main h2').first()).toBeVisible();
	await settled(page, project);
	// Someone else deletes it.
	const status = await page.evaluate(async (id) => {
		const response = await fetch(`/v1/projects/${id}`, {
			method: 'DELETE',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ confirm_name: 'Checkout' })
		});
		return response.status;
	}, project.split('/').at(-1)!);
	expect(status).toBe(204);
	await flicker(page);
	await expect(page.locator('main')).toContainText('This project no longer exists');
	expect(await page.locator('body').innerText()).not.toMatch(SERVER_TEXT);
	await page.locator('main').getByRole('link', { name: 'Projects' }).click();
	await expect(page).toHaveURL(new RegExp(`${at.workspace}/projects$`));
	await expect(page.locator('main')).not.toContainText('Checkout');
});

const FORM_STATES: [string, string, boolean][] = [
	['offline', "Can't connect to the server. Check your connection.", true],
	['500', 'Something went wrong on the server. Try again shortly.', false],
	['429', 'Too many attempts. Try again in 3 min.', true],
	['403', "Your role doesn't allow this. An owner can change it.", true],
	['404', 'Not found. It may have been deleted.', true]
];
test('failures: a form keeps what was typed through every failure', async ({ page }) => {
	test.setTimeout(120_000);
	const at = await open(page, 'light', 'en');
	await page.goto(`${at.workspace}/projects`);
	await page.getByRole('button', { name: 'Create project' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByText('Your computer').click();
	const name = dialog.getByLabel('Name');
	await name.fill('Half done');
	const send = dialog.getByRole('button', { name: 'Create project' });
	for (const [state, line, calm] of FORM_STATES) {
		await fail(page, state, 'writes');
		await send.click();
		const said = dialog.getByRole('alert');
		await expect(said, state).toHaveText(line);
		await expect(said, state).toHaveClass(calm ? /^(?!.*notice-danger)/ : /notice-danger/);
		await expect(name, state).toHaveValue('Half done');
		expect(await page.locator('body').innerText(), state).not.toMatch(SERVER_TEXT);
	}
	// The session ends while the form is open: sign in over it, and it is still there.
	await fail(page, '401', 'writes');
	await send.click();
	const panel = page.getByTestId('session-panel');
	await expect(panel).toBeVisible();
	await fail(page, null);
	await signInAgain(page, words('en'));
	await expect(name).toHaveValue('Half done');
	await expect(dialog.getByRole('alert')).toHaveCount(0);
	await send.click();
	await expect(dialog).toHaveCount(0);
	await expect(page.locator('main')).toContainText('Half done');
});

test('failures: a server that cannot be reached is one line and Try again', async ({ page }) => {
	await open(page, 'light', 'en');
	await fail(page, 'offline', 'all');
	await page.reload();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText("Can't reach the server");
	await expect(page.locator('main')).toContainText("Can't connect to the server.");
	await fail(page, null);
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('main .rows').first()).toBeVisible({ timeout: 15_000 });
});

test('failures: a page that cannot open says its line, no number, and offers to try again', async ({
	page
}) => {
	const at = await open(page, 'light', 'en');
	await fail(page, '500', 'me');
	await page.goto(at.project);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(
		'Something went wrong on the server. Try again shortly.',
		{ timeout: 15_000 }
	);
	const text = await page.locator('body').innerText();
	expect(text).not.toMatch(/\b500\b/);
	expect(text).not.toMatch(SERVER_TEXT);
	await fail(page, null);
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('main .rows').first()).toBeVisible({ timeout: 15_000 });
});

// Every screen: whatever it shows in a failure, it never leaves a skeleton without a word,
// never shows the server's own text, and never offers a retry that cannot help.
const SWEEP: [string, string[]][] = [
	['offline', ['retry']],
	['403', ['ask']],
	['404', ['back']]
];
for (const [state, ways] of SWEEP) {
	for (const [area, screens] of AREAS) {
		test(`failures: ${state} on every ${area} screen`, async ({ page }) => {
			test.setTimeout(420_000);
			const at = await open(page, 'light', 'en');
			await fail(page, state);
			const found: string[] = [];
			for (const path of screens(at)) {
				await page.goto(path);
				await expect(page.locator('main h1, main [role="alert"]').first(), path).toBeAttached({
					timeout: 15_000
				});
				await page
					.locator('main [aria-busy="true"]:visible')
					.first()
					.waitFor({ state: 'hidden', timeout: 12_000 })
					.catch(() => found.push(`${path}: still loading`));
				const seen = await page.locator('main [role="alert"]:visible').evaluateAll((all) =>
					all.map((el) => ({
						way: el.getAttribute('data-way'),
						text: (el.textContent ?? '').trim(),
						ways: el.querySelectorAll('button, a').length
					}))
				);
				for (const notice of seen) {
					if (!notice.text) found.push(`${path}: a notice without words`);
					if (notice.ways > 1) found.push(`${path}: ${notice.ways} ways forward`);
					if (notice.way && !ways.includes(notice.way))
						found.push(`${path}: offers "${notice.way}"`);
				}
				const text = await page.locator('body').innerText();
				const leak = SERVER_TEXT.exec(text);
				if (leak) found.push(`${path}: shows "${leak[0]}"`);
			}
			expect(found).toEqual([]);
		});
	}
}
