/**
 * End-user sign-in (auth.md) on the int stack: the sign-in host `<workspace>.<AUTH_DOMAIN>` is
 * served through the edge's HTTP router (TLS with a certificate of the stack's CA), and the
 * backend's mail goes to the stack's catcher. Chrome reaches the host through
 * `--host-resolver-rules` (playwright.int-stack.config.ts); Node calls (token and userinfo, at
 * the project's issuer) go to AUTH_ADDRESS with the host as SNI and `Host`.
 * scripts/int-stack-e2e.sh sets:
 *
 *   AUTH_DOMAIN    auth.int.test
 *   AUTH_ADDRESS   <edge address>:443
 *   MAIL_URL       http://127.0.0.1:5592/mail
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { request } from 'node:https';
import { expect, type Page } from '@playwright/test';

export const AUTH_DOMAIN = process.env.AUTH_DOMAIN ?? '';
export const AUTH_ADDRESS = process.env.AUTH_ADDRESS ?? '';
const MAIL_URL = process.env.MAIL_URL ?? '';
export const signInConfigured = Boolean(AUTH_DOMAIN && AUTH_ADDRESS && MAIL_URL);

/** Where the app under test returns: a listener of this test process (see `catchCallback`). */
export const APP_CALLBACK = 'http://127.0.0.1:9999/callback';

export function pkce() {
	const verifier = randomBytes(32).toString('base64url');
	return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

export function authorizeUrl(host: string, clientId: string, challenge: string, state: string) {
	const query = new URLSearchParams({
		client_id: clientId,
		redirect_uri: APP_CALLBACK,
		response_type: 'code',
		scope: 'openid email profile',
		state,
		nonce: randomBytes(8).toString('hex'),
		code_challenge: challenge,
		code_challenge_method: 'S256'
	});
	return `https://${host}/oauth/authorize?${query}`;
}

/** A request to the sign-in host from Node; the test certificate is self-signed. */
export function authCall(
	host: string,
	path: string,
	options: { form?: Record<string, string>; bearer?: string } = {}
): Promise<{ status: number; body: string; location?: string }> {
	const [address, port] = AUTH_ADDRESS.split(':');
	const payload = options.form ? new URLSearchParams(options.form).toString() : undefined;
	return new Promise((resolve, reject) => {
		const req = request(
			{
				host: address,
				port: Number(port),
				servername: host,
				path,
				method: payload ? 'POST' : 'GET',
				rejectUnauthorized: false,
				headers: {
					host,
					...(payload ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
					...(options.bearer ? { authorization: `Bearer ${options.bearer}` } : {})
				}
			},
			(res) => {
				let body = '';
				res.setEncoding('utf8');
				res.on('data', (chunk) => (body += chunk));
				res.on('end', () =>
					resolve({ status: res.statusCode ?? 0, body, location: res.headers.location })
				);
			}
		);
		req.on('error', reject);
		req.end(payload);
	});
}

type Mail = { rcpt: string[]; body?: string };

/** Messages caught so far (a count to pass to `mailFor`). */
export async function mailCount(): Promise<number> {
	return ((await (await fetch(MAIL_URL)).json()) as Mail[]).length;
}

/** A raw message with every MIME part decoded (base64 or quoted-printable). */
function decodeMail(raw: string): string {
	return raw
		.split(/\n--[^\n]+\n/)
		.map((part) => {
			const [head, ...rest] = part.split('\n\n');
			const body = rest.join('\n\n');
			if (/transfer-encoding:\s*base64/i.test(head))
				return `${head}\n\n${Buffer.from(body.replace(/\s/g, ''), 'base64').toString('utf8')}`;
			if (/transfer-encoding:\s*quoted-printable/i.test(head))
				return `${head}\n\n${body
					.replace(/=\r?\n/g, '')
					.replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))}`;
			return part;
		})
		.join('\n');
}

/** The newest message to `email` after the first `after`, decoded. */
export async function mailFor(email: string, after: number): Promise<string> {
	let text = '';
	await expect(async () => {
		const all = (await (await fetch(MAIL_URL)).json()) as Mail[];
		const mine = all.slice(after).filter((m) => m.rcpt.join(',').includes(email));
		text = decodeMail(mine.at(-1)?.body ?? '');
		expect(text, `a message to ${email}`).not.toBe('');
	}).toPass({ timeout: 20_000 });
	return text;
}

/**
 * Collects what would show that the browser refused part of the flow: CSP reports in the console
 * ("Refused to send form data …"), page errors, and navigations that failed.
 */
export function watchSignIn(page: Page): string[] {
	const problems: string[] = [];
	page.on('console', (message) => {
		if (/Content Security Policy|Refused to/i.test(message.text()))
			problems.push(`console: ${message.text()}`);
	});
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('requestfailed', (req) => {
		if (req.isNavigationRequest())
			problems.push(`navigation failed: ${req.url()} ${req.failure()?.errorText}`);
	});
	return problems;
}

/**
 * Listens on the app's callback address and resolves with the URL Chrome arrived at: the browser
 * itself followed the sign-in host's redirect. (A listener, not `route()`: Playwright does not
 * route a URL that a redirect leads to.) Call the returned function once; it closes the listener.
 */
export async function catchCallback(page: Page): Promise<() => Promise<URL>> {
	const { hostname, port, origin } = new URL(APP_CALLBACK);
	let arrived: (url: URL) => void = () => {};
	const callback = new Promise<URL>((resolve) => (arrived = resolve));
	const app = createServer((req, res) => {
		arrived(new URL(req.url ?? '/', origin));
		res.writeHead(200, { 'content-type': 'text/html' });
		res.end('<h1>App</h1>');
	});
	await new Promise<void>((resolve) => app.listen(Number(port), hostname, resolve));
	return async () => {
		try {
			const url = await Promise.race([
				callback,
				new Promise<never>((_, reject) =>
					setTimeout(() => reject(new Error(`no redirect to the app; at ${page.url()}`)), 15_000)
				)
			]);
			await expect(page).toHaveURL(new RegExp(`^${APP_CALLBACK}`));
			return url;
		} finally {
			app.close();
		}
	};
}

/** A call at the project's issuer, `https://<project>.<API domain>/auth/v1`. */
export function issuerCall(
	issuer: string,
	path: string,
	options: { form?: Record<string, string>; bearer?: string }
) {
	const { host, pathname } = new URL(issuer);
	return authCall(host, pathname + path, options);
}

/** Redeems an authorization code; returns the token response. */
export async function redeem(issuer: string, clientId: string, code: string, verifier: string) {
	const token = await issuerCall(issuer, '/oauth/token', {
		form: {
			grant_type: 'authorization_code',
			code,
			redirect_uri: APP_CALLBACK,
			client_id: clientId,
			code_verifier: verifier
		}
	});
	expect(token.status, token.body).toBe(200);
	return JSON.parse(token.body) as { access_token: string; id_token: string; token_type: string };
}
