// Cold-load speed of a built dashboard on a slow phone: Chromium with DevTools' "Slow 4G" and a
// 4x slower CPU, a phone-sized screen, an empty cache, over HTTP/2 like the edge serves it.
//   node scripts/speed.mjs [dir=build-mock] [runs=5] [out.json]
// The dir must be a mock build (`npm run build:mock`): the screens need data. The mock answers in
// the page, so its code is kept out of the measurement (served from memory, not the network) and
// each API answer waits one round trip of the throttled network instead.
//
// SPEED_TRACE=1 lists every request: when it was sent, when it finished (ms), its size on the wire
// (KB) and its path; then the long tasks and the layout shifts.
//
// Files are sent the way the backend sends them: `<file>.br` or `<file>.gz` when the build has
// one and the browser accepts it, else the file as it is.
//
// Times are milliseconds from the start of the navigation, the median of the runs:
//   fcp     first contentful paint
//   ready   the screen shows its content: a heading, and nothing in <main> still loading
//   tti     ready, and the main thread has been quiet (no task over 50 ms) for 2 s after it
//   tbt     total blocking time: what the long tasks took beyond 50 ms each
//   cls     cumulative layout shift, without the shifts that follow an input
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { createSecureServer } from 'node:http2';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const root = resolve(process.argv[2] ?? 'build-mock');
const RUNS = Number(process.argv[3] ?? 5);
const out = process.argv[4];
const PORT = Number(process.env.SPEED_PORT ?? 4193);

// DevTools' "Slow 4G" preset: 1.6 Mbit/s down, 750 kbit/s up, 150 ms round trip, with the
// factors DevTools applies to them.
const NETWORK = {
	offline: false,
	latency: 150 * 3.75,
	downloadThroughput: ((1.6 * 1000 * 1000) / 8) * 0.9,
	uploadThroughput: ((750 * 1000) / 8) * 0.9
};
const CPU = 4;
const PHONE = { width: 390, height: 844 };
const QUIET = 2000;

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
	'.woff2': 'font/woff2',
	'.txt': 'text/plain; charset=utf-8'
};

async function fileFor(pathname) {
	const candidate = normalize(join(root, decodeURIComponent(pathname)));
	if (!candidate.startsWith(root)) return null;
	const info = await stat(candidate).catch(() => null);
	return info?.isFile() ? candidate : null;
}

/** A certificate for 127.0.0.1 that lives as long as this run: browsers speak HTTP/2 only over TLS. */
function certificate() {
	const dir = mkdtempSync(join(tmpdir(), 'oxarium-speed-'));
	try {
		execFileSync(
			'openssl',
			[
				...['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'],
				...['-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'), '-days', '1'],
				...['-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1']
			],
			{ stdio: 'ignore' }
		);
		return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const server = createSecureServer(certificate(), async (req, res) => {
	const url = new URL(req.url ?? '/', 'https://localhost');
	const file = (await fileFor(url.pathname)) ?? join(root, 'index.html');
	const accepts = String(req.headers['accept-encoding'] ?? '');
	const headers = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' };
	let body = file;
	for (const [coding, suffix] of [
		['br', '.br'],
		['gzip', '.gz']
	]) {
		if (new RegExp(`\\b${coding}\\b`).test(accepts) && existsSync(file + suffix)) {
			body = file + suffix;
			headers['content-encoding'] = coding;
			break;
		}
	}
	res.writeHead(200, headers);
	res.end(await readFile(body));
});
await new Promise((done) => server.listen(PORT, '127.0.0.1', done));
const ORIGIN = `https://127.0.0.1:${PORT}`;

/** The files a built file imports statically, as paths under the build. */
function staticImports(file, text) {
	const found = [];
	for (const [, path] of text.matchAll(/(?:from|import)\s*"(\.{1,2}\/[^"]+\.js)"/g))
		found.push(normalize(join(file, '..', path)));
	return found;
}

/** Every file reachable from `start` through static imports, with its text. */
async function reachable(start) {
	const seen = new Map();
	const queue = [...start];
	for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
		if (seen.has(file)) continue;
		const text = await readFile(join(root, file), 'utf8');
		seen.set(file, text);
		queue.push(...staticImports(file, text));
	}
	return seen;
}

/**
 * The files that only the mock needs: its own chunk, and what it imports that the page's shell
 * has not loaded by then. They answer from memory, so the mock costs no network time.
 */
async function mockChunks() {
	const dir = '_app/immutable/chunks';
	const own = [];
	for (const name of await readdir(join(root, dir))) {
		if (!name.endsWith('.js')) continue;
		const text = await readFile(join(root, dir, name), 'utf8');
		if (text.includes('oxarium-mock-db')) own.push(join(dir, name));
	}
	if (own.length === 0) throw new Error(`${root} is not a mock build`);
	const html = await readFile(join(root, 'index.html'), 'utf8');
	const shell = await reachable(
		[...html.matchAll(/rel="modulepreload" href="\/([^"]+)"/g)].map(([, path]) => path)
	);
	return [...(await reachable(own))]
		.filter(([file]) => !shell.has(file))
		.map(([file, text]) => ({ name: file, text }));
}
const mock = await mockChunks();

/** Runs in the page before its own code: records paints, shifts, long tasks and "ready". */
function observe() {
	const seen = { fcp: null, cls: 0, tbt: 0, lastTask: 0, readyAt: null, tasks: [], shifts: [] };
	window.__speed = seen;
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries())
			if (entry.name === 'first-contentful-paint') seen.fcp = entry.startTime;
	}).observe({ type: 'paint', buffered: true });
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			if (entry.hadRecentInput) continue;
			seen.cls += entry.value;
			seen.shifts.push([Math.round(entry.startTime), Number(entry.value.toFixed(3))]);
		}
	}).observe({ type: 'layout-shift', buffered: true });
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			seen.tbt += Math.max(0, entry.duration - 50);
			seen.lastTask = Math.max(seen.lastTask, entry.startTime + entry.duration);
			seen.tasks.push([Math.round(entry.startTime), Math.round(entry.duration)]);
		}
	}).observe({ type: 'longtask', buffered: true });
	const check = () => {
		const main = document.querySelector('main');
		const ready =
			!!main?.querySelector('h1') &&
			!main.querySelector('[aria-busy="true"], [data-slot="skeleton"]');
		if (!ready) seen.readyAt = null;
		else if (seen.readyAt === null) seen.readyAt = performance.now();
	};
	new MutationObserver(check).observe(document, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: ['aria-busy']
	});
	setInterval(check, 100);
}

const browser = await chromium.launch();

/** One cold load of `path(at)`; `at` holds the demo's workspace and project paths. */
async function load(path) {
	const context = await browser.newContext({
		viewport: PHONE,
		deviceScaleFactor: 3,
		isMobile: true,
		hasTouch: true,
		ignoreHTTPSErrors: true,
		locale: 'id-ID'
	});
	const page = await context.newPage();
	for (const chunk of mock)
		await page.route(`**/${chunk.name}`, (route) =>
			route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: chunk.text })
		);
	await page.addInitScript((latency) => {
		localStorage.setItem('locale', 'id');
		localStorage.setItem('theme', 'light');
		sessionStorage.setItem('oxarium-mock-latency', String(latency));
	}, NETWORK.latency);
	await page.addInitScript(observe);

	// Unthrottled: fill the mock's data (it lives in this tab) and find the project to open.
	await page.goto(`${ORIGIN}/?mock=demo`);
	await page.waitForURL(/\/w\/[^/]+$/);
	const workspace = new URL(page.url()).pathname;
	const project = await page
		.locator('main ul[aria-labelledby="overview-projects"] a')
		.filter({ hasText: 'Storefront' })
		.first()
		.getAttribute('href');
	await page.goto('about:blank');

	const cdp = await context.newCDPSession(page);
	await cdp.send('Network.enable');
	await cdp.send('Network.clearBrowserCache');
	let bytes = 0;
	let requests = 0;
	const urls = new Map();
	let started = 0;
	cdp.on('Network.requestWillBeSent', (event) => {
		if (event.type === 'Document') started = event.timestamp;
		urls.set(event.requestId, { url: event.request.url, sent: event.timestamp });
	});
	cdp.on('Network.loadingFinished', (event) => {
		const request = urls.get(event.requestId);
		// What the mock answered from memory never crossed the network.
		if (mock.some((chunk) => request?.url.endsWith(chunk.name))) return;
		bytes += event.encodedDataLength;
		requests += 1;
		if (process.env.SPEED_TRACE && request)
			console.log(
				`${Math.round((request.sent - started) * 1000)}`.padStart(6),
				`${Math.round((event.timestamp - started) * 1000)}`.padStart(6),
				`${(event.encodedDataLength / 1024).toFixed(1)}`.padStart(7),
				new URL(request.url).pathname.replace('/_app/immutable/', '')
			);
	});
	await cdp.send('Network.emulateNetworkConditions', NETWORK);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });

	await page.goto(ORIGIN + path({ workspace, project }), { waitUntil: 'commit', timeout: 120_000 });
	const result = await page
		.waitForFunction(
			(quiet) => {
				const seen = window.__speed;
				if (!seen || seen.readyAt === null) return null;
				const tti = Math.max(seen.readyAt, seen.lastTask);
				return performance.now() - tti >= quiet ? { ...seen, tti } : null;
			},
			QUIET,
			{ timeout: 120_000, polling: 250 }
		)
		.then((handle) => handle.jsonValue());
	await context.close();
	if (process.env.SPEED_TRACE) {
		console.log('  long tasks (start, ms):', JSON.stringify(result.tasks));
		console.log('  layout shifts (at, size):', JSON.stringify(result.shifts));
	}
	return {
		fcp: result.fcp,
		ready: result.readyAt,
		tti: result.tti,
		tbt: result.tbt,
		cls: result.cls,
		kb: bytes / 1024,
		requests
	};
}

const SCREENS = [
	['Today', ({ project }) => project],
	['Compute', ({ project }) => `${project}/env/production/compute`],
	['Database', ({ project }) => `${project}/env/production/database`],
	['Billing', ({ project }) => `${project}/billing`]
];

const median = (values) => {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)];
};

const rows = [];
try {
	for (const [name, path] of SCREENS) {
		const runs = [];
		for (let run = 0; run < RUNS; run++) runs.push(await load(path));
		const row = { screen: name };
		for (const key of Object.keys(runs[0])) row[key] = median(runs.map((one) => one[key]));
		rows.push(row);
		console.log(
			name.padEnd(9),
			...['fcp', 'ready', 'tti', 'tbt'].map((key) =>
				`${key} ${Math.round(row[key])} ms`.padEnd(15)
			),
			`cls ${row.cls.toFixed(3)}`.padEnd(10),
			`${row.kb.toFixed(0)} KB in ${row.requests} requests`
		);
	}
} finally {
	await browser.close();
	server.close();
}
if (out)
	writeFileSync(
		out,
		JSON.stringify({ root, runs: RUNS, network: NETWORK, cpu: CPU, rows }, null, '\t')
	);
