// Minimal static server for a built dashboard, behaving like Cloudflare Workers Static Assets:
// rules from <dir>/_headers are applied and unknown paths fall back to index.html (SPA).
// Like the backend, it sends `<file>.br` or `<file>.gz` when the build has one and the browser
// accepts it.
// Used by the e2e tests and for checking the production headers/CSP locally.
//   node scripts/serve.mjs build-mock 4181 [host]
import { createReadStream, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? 'build');
const port = Number(process.argv[3] ?? 4181);
// Loopback unless told otherwise (a shared preview on a private address).
const host = process.argv[4] ?? '127.0.0.1';

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
	'.woff2': 'font/woff2',
	'.txt': 'text/plain; charset=utf-8'
};

/** Parses Cloudflare `_headers`: a path pattern line, then indented `Name: value` or `! Name` lines. */
async function loadRules() {
	const text = await readFile(join(root, '_headers'), 'utf8').catch(() => '');
	const rules = [];
	for (const line of text.split('\n')) {
		if (!line.trim() || line.trimStart().startsWith('#')) continue;
		if (!/^\s/.test(line)) {
			const source = line
				.trim()
				.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
				.replace(/\*/g, '.*');
			rules.push({ pattern: new RegExp(`^${source}$`), set: [], unset: [] });
			continue;
		}
		const rule = rules.at(-1);
		const entry = line.trim();
		if (entry.startsWith('!')) rule?.unset.push(entry.slice(1).trim().toLowerCase());
		else {
			const at = entry.indexOf(':');
			rule?.set.push([entry.slice(0, at).trim().toLowerCase(), entry.slice(at + 1).trim()]);
		}
	}
	return rules;
}

let rules = await loadRules();
let rulesFrom = await headersChanged();

/** When `_headers` was last written (0 if there is none). */
async function headersChanged() {
	return (await stat(join(root, '_headers')).catch(() => null))?.mtimeMs ?? 0;
}

/** A rebuilt directory has new script hashes in its CSP: serve them, not the ones read at start. */
async function refreshRules() {
	const changed = await headersChanged();
	if (changed === rulesFrom) return;
	rulesFrom = changed;
	rules = await loadRules();
}

function headersFor(pathname) {
	const headers = new Map();
	for (const rule of rules) {
		if (!rule.pattern.test(pathname)) continue;
		for (const name of rule.unset) headers.delete(name);
		for (const [name, value] of rule.set) headers.set(name, value);
	}
	return headers;
}

async function fileFor(pathname) {
	const candidate = normalize(join(root, decodeURIComponent(pathname)));
	if (!candidate.startsWith(root)) return null;
	for (const file of [candidate, `${candidate}.html`, join(candidate, 'index.html')]) {
		const info = await stat(file).catch(() => null);
		if (info?.isFile()) return file;
	}
	return null;
}

createServer(async (req, res) => {
	const url = new URL(req.url ?? '/', 'http://localhost');
	if (url.pathname === '/_headers') {
		res.writeHead(404).end();
		return;
	}
	const file = (await fileFor(url.pathname)) ?? join(root, 'index.html');
	await refreshRules();
	const headers = headersFor(url.pathname);
	headers.set('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
	headers.set('vary', 'accept-encoding');
	const accepts = String(req.headers['accept-encoding'] ?? '');
	const coding = [
		['br', '.br'],
		['gzip', '.gz']
	].find(
		([name, suffix]) => new RegExp(`\\b${name}\\b`).test(accepts) && existsSync(file + suffix)
	);
	if (coding) headers.set('content-encoding', coding[0]);
	res.writeHead(200, Object.fromEntries(headers));
	createReadStream(coding ? file + coding[1] : file).pipe(res);
}).listen(port, host, () => {
	console.log(`serving ${root} on http://${host}:${port}`);
});
