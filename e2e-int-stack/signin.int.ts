/**
 * End-user sign-in in real Chrome against a running int stack (../node:
 * `INT_APPS=1 INT_SIGNIN=1 dev/int-stack.sh up`), through the edge's HTTP router: sign-up with a
 * mailed code and consent, password sign-in in a new browser, and the magic link. Each ends at the
 * app with a code that redeems. Chrome enforces the sign-in pages' CSP, so a redirect the policy
 * forbids fails here (it did once: form-action without the app's origin).
 *
 *   scripts/int-stack-e2e.sh
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Browser } from '@playwright/test';
import { totp } from '../e2e/totp';
import {
	APP_CALLBACK,
	AUTH_DOMAIN,
	authCall,
	authorizeUrl,
	catchCallback,
	issuerCall,
	mailCount,
	mailFor,
	pkce,
	redeem,
	signInConfigured,
	watchSignIn
} from './enduser';

const API = process.env.INT_API ?? 'http://127.0.0.1:8580';
const CREDS = process.env.INT_CREDS ?? '../node/dev/.integration/admin.json';

test.describe.configure({ mode: 'serial' });

const endUser = {
	email: `ana.${Date.now().toString(36)}@example.com`,
	password: 'Kopi-Tubruk-Pagi-77',
	/** When the sign-up code was mailed: the backend sends one message per address a minute. */
	mailedAt: 0
};
const signin = { host: '', issuer: '', clientId: '' };

/** The operator's session on the stack's API (password, then TOTP when enrolled). */
async function operator() {
	const creds = JSON.parse(readFileSync(CREDS, 'utf8')) as {
		email: string;
		password: string;
		totp_secret?: string;
	};
	let cookie = '';
	const call = async <T = unknown>(method: string, path: string, body?: unknown): Promise<T> => {
		const response = await fetch(API + path, {
			method,
			headers: {
				origin: API,
				cookie,
				...(body === undefined ? {} : { 'content-type': 'application/json' })
			},
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const set = response.headers.getSetCookie();
		if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
		const text = await response.text();
		expect(response.status, `${method} ${path}: ${text.slice(0, 300)}`).toBeLessThan(400);
		return (text ? JSON.parse(text) : null) as T;
	};
	const login = await call<{ status?: string; mfa_ticket?: string }>('POST', '/v1/auth/login', {
		email: creds.email,
		password: creds.password
	});
	if (login.status === 'mfa_required')
		await call('POST', '/v1/auth/login/mfa', {
			mfa_ticket: login.mfa_ticket,
			code: totp(creds.totp_secret ?? '').code
		});
	return call;
}

async function endUserPage(browser: Browser) {
	const context = await browser.newContext({ locale: 'en-US', ignoreHTTPSErrors: true });
	const page = await context.newPage();
	return { page, problems: watchSignIn(page), done: () => context.close() };
}

test.beforeAll(async () => {
	test.skip(!signInConfigured, 'AUTH_DOMAIN, AUTH_ADDRESS and MAIL_URL are not set');
	const call = await operator();
	const workspace = (await call<{ data: { id: string; slug: string }[] }>('GET', '/v1/workspaces'))
		.data[0];
	// PUT is the whole document: left-out fields go back to their defaults.
	await call('PUT', `/v1/workspaces/${workspace.id}/auth`, {
		enabled: true,
		signup: 'open',
		methods: { password: true, email_code: true }
	});
	const project = await call<{ id: string }>('POST', `/v1/workspaces/${workspace.id}/projects`, {
		name: `Sign-in e2e ${Date.now().toString(36)}`
	});
	const auth = await call<{ login_url: string; oidc: { issuer: string; client_id: string } }>(
		'PATCH',
		`/v1/projects/${project.id}/auth`,
		{ redirect_uris: [APP_CALLBACK] }
	);
	signin.host = new URL(auth.login_url).host;
	signin.issuer = auth.oidc.issuer;
	signin.clientId = auth.oidc.client_id;
	expect(signin.host).toBe(`${workspace.slug}.${AUTH_DOMAIN}`);
	// The workspace's sign-in database is created when sign-in turns on: the pages answer 503
	// until it is ready.
	const authorize = new URL(authorizeUrl(signin.host, signin.clientId, pkce().challenge, 'probe'));
	await expect(async () => {
		const start = await authCall(signin.host, authorize.pathname + authorize.search);
		expect(start.status, 'authorize redirects to the sign-in form').toBe(303);
		const form = new URL(start.location!, authorize);
		expect((await authCall(signin.host, form.pathname + form.search)).status).toBe(200);
	}).toPass({ timeout: 300_000, intervals: [2_000] });
});

test('sign-up in Chrome: mailed code, password, consent, back to the app', async ({ browser }) => {
	const { page, problems, done } = await endUserPage(browser);
	const { verifier, challenge } = pkce();
	const arrived = await catchCallback(page);

	await page.goto(authorizeUrl(signin.host, signin.clientId, challenge, 'sign-up'));
	await page.getByRole('link', { name: 'Create an account' }).click();
	const before = await mailCount();
	await page.getByLabel('Email').fill(endUser.email);
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
	const code = (await mailFor(endUser.email, before)).match(/\b(\d{6})\b/)?.[1];
	endUser.mailedAt = Date.now();
	expect(code, 'a 6-digit code in the mail').toBeTruthy();
	await page.getByLabel('Code').fill(code!);
	await page.getByRole('button', { name: 'Verify' }).click();
	await expect(page.getByRole('heading', { name: 'Choose a password' })).toBeVisible();
	await page.getByLabel('New password').fill(endUser.password);
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Allow access' })).toBeVisible();
	await page.getByRole('button', { name: 'Allow' }).click();

	const back = await arrived();
	expect(back.searchParams.get('state')).toBe('sign-up');
	expect(back.searchParams.get('iss')).toBe(signin.issuer);
	const tokens = await redeem(
		signin.issuer,
		signin.clientId,
		back.searchParams.get('code')!,
		verifier
	);
	const me = await issuerCall(signin.issuer, '/oauth/userinfo', { bearer: tokens.access_token });
	expect(me.status).toBe(200);
	expect(JSON.parse(me.body)).toMatchObject({ email: endUser.email, email_verified: true });
	expect(problems).toEqual([]);
	await done();
});

test('password sign-in in a new browser: back to the app', async ({ browser }) => {
	const { page, problems, done } = await endUserPage(browser);
	const { verifier, challenge } = pkce();
	const arrived = await catchCallback(page);

	await page.goto(authorizeUrl(signin.host, signin.clientId, challenge, 'password'));
	const form = page.locator('form').filter({ has: page.getByLabel('Password') });
	await form.getByLabel('Email').fill(endUser.email);
	await form.getByLabel('Password').fill(endUser.password);
	await form.getByRole('button', { name: 'Sign in' }).click();
	// Consent was given at sign-up; answer it only if the server asks again.
	await page
		.getByRole('button', { name: 'Allow' })
		.click({ timeout: 3_000 })
		.catch(() => {});

	const back = await arrived();
	expect(back.searchParams.get('state')).toBe('password');
	await redeem(signin.issuer, signin.clientId, back.searchParams.get('code')!, verifier);
	expect(problems).toEqual([]);
	await done();
});

test('magic link: the link from the mail, in the same browser', async ({ browser }) => {
	// The second message to the same address waits for the mail limit's minute.
	test.setTimeout(120_000);
	await new Promise((resolve) =>
		setTimeout(resolve, Math.max(0, endUser.mailedAt + 61_000 - Date.now()))
	);
	const { page, problems, done } = await endUserPage(browser);
	const { verifier, challenge } = pkce();
	const arrived = await catchCallback(page);

	await page.goto(authorizeUrl(signin.host, signin.clientId, challenge, 'link'));
	const form = page
		.locator('form')
		.filter({ has: page.getByRole('button', { name: 'Email me a code' }) });
	const before = await mailCount();
	await form.getByLabel('Email').fill(endUser.email);
	await form.getByRole('button', { name: 'Email me a code' }).click();
	await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
	const link = (await mailFor(endUser.email, before)).match(
		/https:\/\/[^\s"<>]+\/signin\/link\?token=[A-Za-z0-9_-]{64}/
	)?.[0];
	expect(link, 'a magic link in the mail').toBeTruthy();
	await page.goto(link!);
	await expect(page.getByRole('heading', { name: 'Continue signing in' })).toBeVisible();
	await page.getByRole('button', { name: 'Continue' }).click();
	await page
		.getByRole('button', { name: 'Allow' })
		.click({ timeout: 3_000 })
		.catch(() => {});

	const back = await arrived();
	expect(back.searchParams.get('state')).toBe('link');
	await redeem(signin.issuer, signin.clientId, back.searchParams.get('code')!, verifier);
	expect(problems).toEqual([]);
	await done();
});
