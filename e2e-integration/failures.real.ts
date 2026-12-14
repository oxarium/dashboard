import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { freshTotp, totp } from '../e2e/totp';

/**
 * The failure states of the four main screens against the real backend (scripts/integration.sh
 * with FAILURES=1): no connection, the database gone under the backend, something deleted while
 * it is open, a role taken away, an ended session, too many sign-in attempts. Each row of the
 * report is what the backend really answered and what the page said about it.
 *
 * Stops and starts the stack's own Postgres container; nothing outside the stack is touched.
 */
const OWNER = { name: 'Rani Wijaya', email: 'rani@example.com', password: 'correct horse battery' };
const DEV = {
	name: 'Bima Santoso',
	email: 'bima@example.com',
	password: 'another long passphrase'
};
const SETUP_TOKEN = process.env.SETUP_TOKEN ?? '';
const STACK = process.env.COMPOSE_PROJECT_NAME ?? 'oxarium-dash';
const REPORT = process.env.FAILURES_REPORT ?? 'test-results/failures-real.json';

test.describe.configure({ mode: 'serial' });
test.setTimeout(600_000);

/** The backend's own words and codes: none of them may reach the page. */
const SERVER_TEXT =
	/The resource does not exist|not allowed to perform|Authentication is required|try again later|retry after the delay|retry shortly|session is invalid|about:blank|request_id|rate_limited|not_found|\bforbidden\b|overloaded|_not_ready|_unavailable|session_expired|unauthenticated|\binternal\b|Failed to fetch|TypeError|\bat \w+ \(/;

type Row = {
	state: string;
	screen: string;
	answers: string[];
	line: string;
	way: string;
	press: string[];
	note?: string;
};
const rows: Row[] = [];
/**
 * What did not hold. Asserted by the last test: a test that fails here would end the worker, and
 * with it the signed-in page and the authenticator the later states need.
 */
const findings: string[] = [];
const hold = (ok: boolean, what: string) => {
	if (!ok) findings.push(what);
};
const save = () => {
	mkdirSync(dirname(REPORT), { recursive: true });
	writeFileSync(REPORT, JSON.stringify(rows, null, '\t'));
};
test.afterEach(save);

let context: BrowserContext;
let page: Page;
const owner = { secret: '', step: 0 };
const at = { workspaceId: '', workspace: '/w/acme' };
/** What the backend answered since the last `heard()`: "503 database_unavailable, Retry-After 2". */
let answers = new Set<string>();
const heard = () => {
	const all = [...answers].sort();
	answers = new Set();
	return all;
};

function listen(page: Page) {
	page.on('response', (response) => {
		if (!response.url().includes('/v1/') || response.status() < 400) return;
		const wait = response.headers()['retry-after'];
		void response
			.json()
			.then(
				(body: { code?: string }) => body.code ?? 'no code',
				() => 'not a problem document'
			)
			.then((code) =>
				answers.add(`${response.status()} ${code}${wait ? `, Retry-After ${wait}` : ''}`)
			);
	});
	page.on('requestfailed', (request) => {
		if (request.url().includes('/v1/')) answers.add('no answer');
	});
}

test.beforeAll(async ({ browser }) => {
	context = await browser.newContext({ locale: 'en-US' });
	await context.addInitScript(() => localStorage.setItem('locale', 'en'));
	page = await context.newPage();
	page.setDefaultTimeout(15_000);
	listen(page);
});
test.afterAll(async () => {
	save();
	await context.close();
});

const call = (page: Page, method: string, path: string, body?: unknown) =>
	page.evaluate(
		async ([method, path, body]) => {
			const response = await fetch(path as string, {
				method: method as string,
				headers: { 'content-type': 'application/json' },
				...(body === null ? {} : { body: JSON.stringify(body) })
			});
			const text = await response.text();
			return { status: response.status, data: text ? (JSON.parse(text) as unknown) : null };
		},
		[method, path, body ?? null] as const
	);

/** The browser reports the connection gone and back; open pages then ask for their data again. */
const flicker = (page: Page) =>
	page.evaluate(() => {
		window.dispatchEvent(new Event('offline'));
		window.dispatchEvent(new Event('online'));
	});

const quiet = async (page: Page) => {
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible')).toHaveCount(0);
};

const SCREENS = (project: string): [string, string][] => [
	['Today', project],
	['Compute', `${project}/env/production/compute`],
	['Database', `${project}/env/production/database`],
	['Billing', `${project}/billing`]
];

/** What the page says once it has met the failure: its first notice, or the sign-in panel. */
async function said(page: Page, state: string, screen: string, wait = 20_000): Promise<Row> {
	const any = page
		.locator(
			'main [role="alert"]:visible, [data-testid="session-panel"], main [data-testid="project-gone"]'
		)
		.first();
	const shown = await any
		.waitFor({ state: 'visible', timeout: wait })
		.then(() => true)
		.catch(() => false);
	await page.waitForTimeout(500);
	// The sign-in panel covers the page: it is what the person sees, whatever is under it.
	const over = page.getByTestId('session-panel');
	const notice = (await over.count()) ? over : any;
	const row: Row = { state, screen, answers: heard(), line: '', way: '', press: [] };
	if (shown) {
		const panel = (await notice.getAttribute('data-testid')) === 'session-panel';
		row.way = panel ? 'sign_in' : ((await notice.getAttribute('data-way')) ?? '');
		row.line = panel
			? ((await notice.getByRole('heading').textContent()) ?? '').trim()
			: (
					(await notice
						.locator('span')
						.first()
						.textContent()
						.catch(() => null)) ??
					(await notice.textContent()) ??
					''
				)
					.replace(/\s+/g, ' ')
					.trim();
		row.press = panel
			? ['Sign in']
			: (await notice.locator('button, a').allTextContents()).map((text) => text.trim());
		if (!panel && !row.way) {
			// An empty state: its title is the line.
			row.line = ((await notice.locator('p').first().textContent()) ?? '').trim();
			row.way = 'back';
		}
	} else {
		row.note = `nothing said; the page shows: ${(await page.locator('main').innerText())
			.replace(/\s+/g, ' ')
			.slice(0, 160)}`;
	}
	const leak = SERVER_TEXT.exec(await page.locator('body').innerText());
	if (leak) row.note = `${row.note ? `${row.note}; ` : ''}shows the server's "${leak[0]}"`;
	hold(!leak, `${state} on ${screen}: the server's "${leak?.[0]}" is on the page`);
	rows.push(row);
	return row;
}

async function newProject(name: string): Promise<{ id: string; path: string }> {
	const made = await call(page, 'POST', `/v1/workspaces/${at.workspaceId}/projects`, { name });
	expect(made.status, `create project ${name}`).toBe(201);
	const id = (made.data as { id: string }).id;
	return { id, path: `${at.workspace}/p/${id}` };
}

async function signInOnPanel(page: Page) {
	const panel = page.getByTestId('session-panel');
	await panel.locator('input[name="password"]').fill(OWNER.password);
	await panel.getByRole('button', { name: 'Sign in', exact: true }).click();
	const next = await freshTotp(owner.secret, owner.step);
	owner.step = next.step;
	await panel.locator('input[name="code"]').fill(next.code);
	await expect(panel).toHaveCount(0, { timeout: 30_000 });
}

let project = { id: '', path: '' };

test('setup: an owner with two-step verification and a project', async () => {
	expect(SETUP_TOKEN, 'SETUP_TOKEN env var').not.toBe('');
	await page.goto('/');
	await expect(page).toHaveURL(/\/setup$/);
	await page.getByLabel('Setup token').fill(SETUP_TOKEN);
	await page.getByLabel('Name', { exact: true }).fill(OWNER.name);
	await page.getByLabel('Email').fill(OWNER.email);
	await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
	await page.getByLabel('Workspace name').fill('Acme');
	await Promise.all([
		page.waitForResponse((r) => r.url().endsWith('/v1/auth/setup'), { timeout: 60_000 }),
		page.getByRole('button', { name: 'Create owner account' }).click()
	]);
	await expect(page).toHaveURL(/\/account\/security/);
	owner.secret = (await page.locator('main code').first().textContent())!.replace(/\s/g, '');
	const enrolled = totp(owner.secret);
	owner.step = enrolled.step;
	await page.getByLabel('6-digit code').fill(enrolled.code);
	await page.getByRole('button', { name: 'Confirm' }).click();
	await expect(page.getByRole('heading', { name: 'Recovery codes' })).toBeVisible();
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(page).toHaveURL(/\/w\/acme$/);
	const me = await call(page, 'GET', '/v1/me');
	at.workspaceId = (me.data as { workspaces: { id: string }[] }).workspaces[0]!.id;
	project = await newProject('Storefront');
	heard();
});

test('as it is: what the four screens answer on a server with no node', async () => {
	for (const [screen, path] of SCREENS(project.path)) {
		await page.goto(path);
		await quiet(page);
		const row: Row = { state: 'as it is', screen, answers: heard(), line: '', way: '', press: [] };
		row.line = (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 200);
		const leak = SERVER_TEXT.exec(await page.locator('body').innerText());
		hold(!leak, `as it is on ${screen}: the server's "${leak?.[0]}" is on the page`);
		rows.push(row);
	}
});

test('offline: no connection under an open screen, and back', async () => {
	for (const [screen, path] of SCREENS(project.path)) {
		await page.goto(path);
		await quiet(page);
		heard();
		await context.setOffline(true);
		await flicker(page);
		// The shell says it on every screen; a part that could not load says so itself too.
		const shell = page.getByTestId('offline');
		const shown = await shell.waitFor({ state: 'visible', timeout: 10_000 }).then(
			() => true,
			() => false
		);
		await page.waitForTimeout(1_500);
		const part = page.locator('main [role="alert"]:visible').first();
		const partLine = (await part.count())
			? ((await part.locator('span').first().textContent()) ?? '').trim()
			: '';
		const row: Row = {
			state: 'offline',
			screen,
			answers: heard(),
			line: shown ? ((await shell.textContent()) ?? '').trim() : '',
			way: 'wait',
			press: (await part.count())
				? (await part.locator('button, a').allTextContents()).map((text) => text.trim())
				: [],
			note: partLine ? `and in the page: "${partLine}"` : 'the page keeps what it last loaded'
		};
		rows.push(row);
		hold(
			row.line === "You're offline. The page updates when the connection is back.",
			`offline on ${screen}: the shell said "${row.line}"`
		);
		hold(
			!partLine || partLine === "Can't connect to the server. Check your connection.",
			`offline on ${screen}: the page said "${partLine}"`
		);
		const leak = SERVER_TEXT.exec(await page.locator('body').innerText());
		hold(!leak, `offline on ${screen}: the server's "${leak?.[0]}" is on the page`);
		await context.setOffline(false);
		await flicker(page);
		const back = await page
			.locator('main [role="alert"]:visible, [data-testid="offline"]')
			.first()
			.waitFor({ state: 'hidden', timeout: 20_000 })
			.then(
				() => true,
				() => false
			);
		row.note += back ? '; back by itself with the connection' : '; did NOT come back by itself';
		hold(back, `offline on ${screen}: did not come back with the connection`);
		heard();
	}
});

const postgres = (verb: 'stop' | 'start') =>
	execFileSync('docker', [verb, `${STACK}-postgres-1`], { stdio: 'ignore' });

test('5xx: the database goes away under the backend, and comes back', async () => {
	for (const [screen, path] of SCREENS(project.path)) {
		await page.goto(path);
		await quiet(page);
		heard();
		postgres('stop');
		try {
			await flicker(page);
			const row = await said(page, '5xx', screen, 60_000);
			if (row.line) {
				hold(
					row.line === 'The server is busy right now. Try again in a moment.' ||
						row.line === 'Something went wrong on the server. Try again shortly.',
					`5xx on ${screen}: said "${row.line}"`
				);
				hold(row.press.join() === 'Try again', `5xx on ${screen}: offers ${row.press.join(', ')}`);
			} else {
				// A screen that keeps showing what it last loaded loses nothing and says nothing.
				row.note = `kept what it last loaded and said nothing: ${row.note ?? ''}`;
			}
			postgres('start');
			const alone = await page
				.locator('main [role="alert"]:visible')
				.first()
				.waitFor({ state: 'hidden', timeout: 45_000 })
				.then(
					() => true,
					() => false
				);
			if (!alone) await page.getByRole('button', { name: 'Try again' }).first().click();
			const recovered = await page
				.locator('main [role="alert"]:visible')
				.first()
				.waitFor({ state: 'hidden', timeout: 45_000 })
				.then(
					() => true,
					() => false
				);
			hold(recovered, `5xx on ${screen}: did not recover`);
			row.note = `${row.note ? `${row.note}; ` : ''}${alone ? 'came back by itself' : 'came back after Try again'}`;
		} finally {
			postgres('start');
		}
		// The backend has its connections again before the next screen.
		await expect
			.poll(async () => (await call(page, 'GET', '/v1/me')).status, { timeout: 60_000 })
			.toBe(200);
		heard();
	}
});

test('404: the project is deleted while its screen is open', async () => {
	const other = await context.newPage();
	await other.goto(at.workspace);
	for (const [screen] of SCREENS('')) {
		const doomed = await newProject(`Doomed ${screen}`);
		const path = SCREENS(doomed.path).find(([name]) => name === screen)![1];
		await page.goto(path);
		await quiet(page);
		heard();
		const gone = await call(other, 'DELETE', `/v1/projects/${doomed.id}`, {
			confirm_name: `Doomed ${screen}`
		});
		expect(gone.status, 'delete the project').toBe(204);
		await flicker(page);
		const row = await said(page, '404', screen);
		hold(
			row.line === 'This project no longer exists',
			`404 on ${screen}: said "${row.line}" (${row.note ?? ''})`
		);
		hold(row.press.join() === 'Projects', `404 on ${screen}: offers ${row.press.join(', ')}`);
	}
	await other.close();
});

test('403: a role is taken away while the screens are open', async ({ browser }) => {
	await page.goto(`${at.workspace}/members`);
	await page.getByRole('button', { name: 'Invite member' }).first().click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Email').fill(DEV.email);
	await dialog.getByRole('button', { name: 'Create invitation' }).click();
	const invite = (await dialog.locator('output').textContent())!.trim();
	await dialog.getByRole('button', { name: 'Done' }).click();

	const theirs = await browser.newContext({ locale: 'en-US' });
	await theirs.addInitScript(() => localStorage.setItem('locale', 'en'));
	const dev = await theirs.newPage();
	dev.setDefaultTimeout(15_000);
	listen(dev);
	await dev.goto(new URL(invite).pathname);
	await dev.getByLabel('Name', { exact: true }).fill(DEV.name);
	await dev.getByLabel('Password', { exact: true }).fill(DEV.password);
	await dev.getByRole('button', { name: 'Create account and join' }).click();
	await expect(dev).toHaveURL(/\/w\/acme/);
	const theirId = ((await call(dev, 'GET', '/v1/me')).data as { account: { id: string } }).account
		.id;
	heard();

	// A page their role may not read, opened by its address.
	await dev.goto(`${at.workspace}/audit`);
	const audit = await said(dev, '403', 'Audit log (by address)');
	hold(
		audit.line === "Your role doesn't allow this. An owner can change it.",
		`403 on the audit log: said "${audit.line}" (${audit.note ?? ''})`
	);
	hold(audit.press.join() === 'Members', `403 on the audit log: offers ${audit.press.join(', ')}`);

	// Developer to viewer, while each main screen is open.
	for (const [screen, path] of SCREENS(project.path)) {
		const up = await call(page, 'PATCH', `/v1/workspaces/${at.workspaceId}/members/${theirId}`, {
			role: 'developer'
		});
		expect([200, 204], 'back to developer').toContain(up.status);
		await dev.goto(path);
		await quiet(dev);
		heard();
		const down = await call(page, 'PATCH', `/v1/workspaces/${at.workspaceId}/members/${theirId}`, {
			role: 'viewer'
		});
		expect([200, 204], 'down to viewer').toContain(down.status);
		await flicker(dev);
		const row = await said(dev, '403', screen, 8_000);
		if (!row.line) row.note = `a viewer may read this screen: ${row.note ?? ''}`;
	}
	await theirs.close();
});

test('session: it ends under each open screen, and under a half-filled form', async () => {
	for (const [screen, path] of SCREENS(project.path)) {
		await page.goto(path);
		await quiet(page);
		heard();
		await context.clearCookies();
		await flicker(page);
		const row = await said(page, 'session ended', screen);
		hold(row.line === 'Your session ended', `session on ${screen}: said "${row.line}"`);
		await signInOnPanel(page);
		expect(new URL(page.url()).pathname, `session on ${screen}: same page`).toBe(path);
		await quiet(page);
		// What failed while nobody was signed in loads again; give it a moment.
		const clean = await page
			.locator('main [role="alert"]:visible')
			.first()
			.waitFor({ state: 'hidden', timeout: 10_000 })
			.then(
				() => true,
				() => false
			);
		hold(clean, `session on ${screen}: a failure is still said 10 s after signing in`);
		heard();
	}

	await page.goto(`${at.workspace}/projects`);
	await page.getByRole('button', { name: 'Create project' }).first().click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Name').fill('Half done');
	await context.clearCookies();
	await dialog.getByRole('button', { name: 'Create project' }).click();
	const row = await said(page, 'session ended', 'Create project (form sent)');
	hold(row.line === 'Your session ended', `session under a form: said "${row.line}"`);
	await signInOnPanel(page);
	await expect(dialog.getByLabel('Name')).toHaveValue('Half done');
	row.note = 'the name typed before is still in the form after signing in';
	await dialog.getByRole('button', { name: 'Create project' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page.locator('main')).toContainText('Half done');
	heard();
});

test('409: sign-in is turned on and its database is not ready', async () => {
	// No node runs here, so the workspace database this needs never becomes ready.
	const on = await call(page, 'PUT', `/v1/workspaces/${at.workspaceId}/auth`, { enabled: true });
	heard();
	for (const [screen, path] of [
		['Billing', `${project.path}/billing`],
		['Auth', `${project.path}/auth`]
	] as const) {
		await page.goto(path);
		await quiet(page).catch(() => {});
		await page.waitForTimeout(2_000);
		const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
		const leak = SERVER_TEXT.exec(await page.locator('body').innerText());
		rows.push({
			state: '409',
			screen,
			answers: heard(),
			line: text.slice(0, 220),
			way: '',
			press: [],
			note: `turning sign-in on answered ${on.status}${leak ? `; shows the server's "${leak[0]}"` : ''}`
		});
		hold(!leak, `409 on ${screen}: the server's "${leak?.[0]}" is on the page`);
	}
});

test('429: too many sign-in attempts', async () => {
	await page.goto(project.path);
	await quiet(page);
	await context.clearCookies();
	await flicker(page);
	const panel = page.getByTestId('session-panel');
	await expect(panel).toBeVisible({ timeout: 20_000 });
	heard();
	// Not the owner's address: their own sign-in stays open.
	await panel.locator('input[type="email"]').fill('nobody@example.com');
	let limited = false;
	for (let i = 0; i < 40 && !limited; i++) {
		await panel.locator('input[name="password"]').fill(`wrong password ${i}`);
		const [answer] = await Promise.all([
			page.waitForResponse((r) => r.url().endsWith('/v1/auth/login'), { timeout: 60_000 }),
			panel.getByRole('button', { name: 'Sign in', exact: true }).click()
		]);
		limited = answer.status() === 429;
		await expect(panel.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
	}
	const line = ((await panel.getByRole('alert').textContent()) ?? '').trim();
	const leak = SERVER_TEXT.exec(await page.locator('body').innerText());
	rows.push({
		state: '429',
		screen: 'Sign-in panel',
		answers: heard().filter((answer) => answer.startsWith('429')),
		line,
		way: 'wait',
		press: [],
		...(leak ? { note: `shows the server's "${leak[0]}"` } : {})
	});
	hold(limited, '429: the backend did not limit 40 sign-in attempts');
	hold(/^Too many attempts\. Try again in \d+ (s|min|h)\.$/.test(line), `429: said "${line}"`);
	hold(!leak, `429: the server's "${leak?.[0]}" is on the page`);
});

test('every state had its line and its way forward', () => {
	expect(findings).toEqual([]);
});
