import { expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

/**
 * The recorder of a walk through the dashboard on a real backend: every screen opened and every
 * action done is one row, with the API answers of 400 and above and the console errors it
 * caused. Nothing stops at the first fault, so one run tells the whole story.
 */
export type Row = {
	area: string;
	what: string;
	kind: 'screen' | 'action';
	path: string;
	/** `no node`: it needs the data plane, which the stack does not run. */
	result: 'OK' | 'broken' | 'off' | 'no node';
	requests: string[];
	/** Refusals that are the API's way to say "not yet": no fault, but said in the report. */
	expected: string[];
	console: string[];
	note: string;
};
/** Requests that are refused by design, so they are no fault. */
export type Allow = RegExp[];

export function startWalk(page: Page, options: { shots?: string; notYet?: Allow } = {}) {
	const shots = options.shots ?? '';
	const notYet = options.notYet ?? [];
	const rows: Row[] = [];
	const failed: string[] = [];
	const noise: string[] = [];

	page.on('pageerror', (error) => noise.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
			noise.push(`console.error: ${message.text().slice(0, 300)}`);
	});
	page.on('response', (response) => {
		const url = new URL(response.url());
		if (!url.pathname.startsWith('/v1/') || response.status() < 400) return;
		const line = `${response.request().method()} ${url.pathname} ${response.status()}`;
		failed.push(line);
		const at = failed.length - 1;
		void response
			.text()
			.catch(() => '')
			.then((body) => {
				const code = /"code":"([^"]+)"/.exec(body)?.[1];
				if (code) failed[at] = `${line} ${code}`;
			});
	});

	const mark = () => ({ failed: failed.length, noise: noise.length });
	async function since(from: ReturnType<typeof mark>, allow: Allow = []) {
		// The codes of the last answers are read a moment after the answers themselves.
		await page.waitForTimeout(150);
		const all = [...new Set(failed.slice(from.failed))];
		const fine = (line: string) => [...notYet, ...allow].some((ok) => ok.test(line));
		return {
			requests: all.filter((line) => !fine(line)),
			expected: all.filter(fine),
			console: noise.slice(from.noise)
		};
	}

	/** Opens a screen and writes its row. `off`: the server does not offer this part. */
	async function screen(area: string, what: string, path: string, allow: Allow = []) {
		const from = mark();
		let note: string;
		let result: Row['result'] = 'OK';
		try {
			await page.goto(path);
			await expect(page.locator('main h1').first()).toBeVisible();
			await page.waitForLoadState('networkidle');
			const main = (await page.locator('main').innerText()).replace(/\s+/g, ' ').trim();
			if (/isn.t on this server yet/.test(main)) result = 'off';
			const alerts = await page.locator('main [role="alert"]').allTextContents();
			if (alerts.length) note = `says: ${alerts.join(' | ').replace(/\s+/g, ' ').slice(0, 200)}`;
			else note = main.slice(0, 240);
		} catch (error) {
			result = 'broken';
			note = String(error).split('\n')[0]!.slice(0, 200);
		}
		const seen = await since(from, allow);
		if (result === 'OK' && (seen.requests.length || seen.console.length)) result = 'broken';
		rows.push({ area, what, kind: 'screen', path, result, ...seen, note });
	}

	/** Does one thing on the screen that is open and writes its row. */
	async function action(area: string, what: string, steps: () => Promise<void>, allow: Allow = []) {
		const from = mark();
		let note = '';
		let result: Row['result'] = 'OK';
		try {
			await steps();
		} catch (error) {
			result = 'broken';
			note = String(error).split('\n').slice(0, 3).join(' ').slice(0, 300);
			if (shots) {
				mkdirSync(shots, { recursive: true });
				const name = `${area} ${what}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
				await page.screenshot({ path: `${shots}/failed-${name}.png` }).catch(() => undefined);
			}
			// Whatever was left open must not block the next screen.
			await page.keyboard.press('Escape').catch(() => undefined);
		}
		const seen = await since(from, allow);
		if (result === 'OK' && (seen.requests.length || seen.console.length)) result = 'broken';
		// Refused only with "not yet": the dashboard did its part, the data plane is not there.
		if (
			result === 'broken' &&
			!seen.requests.length &&
			!seen.console.length &&
			seen.expected.length
		)
			result = 'no node';
		rows.push({
			area,
			what,
			kind: 'action',
			path: new URL(page.url()).pathname,
			result,
			...seen,
			note
		});
	}

	async function shot(name: string) {
		if (!shots) return;
		mkdirSync(shots, { recursive: true });
		await page.waitForLoadState('networkidle');
		await page.screenshot({ path: `${shots}/${name}.png` });
	}

	/** A call to the API from the page: the session's cookie, or a token in its place. */
	const api = <T>(path: string, init?: { method: string; body?: unknown; token?: string }) =>
		page.evaluate(
			async ({ path, init }) => {
				const response = await fetch(path, {
					method: init?.method ?? 'GET',
					credentials: init?.token ? 'omit' : 'include',
					headers: {
						...(init?.body === undefined ? {} : { 'content-type': 'application/json' }),
						...(init?.token
							? { authorization: `Bearer ${init.token}`, 'x-change-reason': 'walk: rotate the key' }
							: {})
					},
					...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) })
				});
				return { status: response.status, body: (await response.json().catch(() => null)) as T };
			},
			{ path, init }
		);

	/** Writes the rows (and what else the report wants) as JSON. */
	function save(file: string, more: Record<string, unknown> = {}) {
		mkdirSync(file.replace(/\/[^/]*$/, ''), { recursive: true });
		writeFileSync(file, JSON.stringify({ ...more, rows }, null, '\t'));
	}

	/** The rows as lines for the test's output. */
	function summary() {
		const bad = rows.filter((row) => row.result === 'broken').length;
		const lines = rows.map(
			(row) =>
				`${row.result.padEnd(7)} ${row.kind.padEnd(6)} ${row.area} / ${row.what}` +
				(row.requests.length ? `\n         requests: ${row.requests.join('; ')}` : '') +
				(row.expected.length ? `\n         not yet: ${row.expected.join('; ')}` : '') +
				(row.console.length ? `\n         console: ${row.console.join('; ')}` : '') +
				(row.result !== 'OK' && row.note ? `\n         ${row.note}` : '')
		);
		return `WALK\n${lines.join('\n')}\nWALK ${rows.length} rows, ${bad} broken`;
	}

	return { rows, mark, since, screen, action, shot, api, save, summary };
}
export type Walk = ReturnType<typeof startWalk>;
