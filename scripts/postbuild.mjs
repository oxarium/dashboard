// Post-build checks and header generation.
//   node scripts/postbuild.mjs <dir> [--mock]
// 1. Copies the CSP that SvelteKit wrote into <dir>/index.html (with the hash of its inline
//    bootstrap script) into <dir>/_headers, adding header-only directives (frame-ancestors).
// 2. For production builds, fails if any trace of the development mock made it into the output.
// 3. Writes <dir>/preload.js: the files each route needs, so a cold load of any address starts
//    fetching that route's code with the app's own, not after it.
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { headerOnlyDirectives } from '../csp.config.js';

const [dir, flag] = process.argv.slice(2);
if (!dir) {
	console.error('usage: postbuild.mjs <dir> [--mock]');
	process.exit(2);
}
const mock = flag === '--mock';

function fail(message) {
	console.error(`postbuild: ${message}`);
	process.exit(1);
}

const html = await readFile(join(dir, 'index.html'), 'utf8');
const match = html.match(/<meta http-equiv="content-security-policy" content="([^"]+)"/i);
if (!match) fail('no CSP <meta> tag in index.html');
const policy = match[1].replaceAll('&#39;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');
if (/unsafe-inline/.test(policy.replace(/style-src-attr [^;]+/, ''))) {
	fail(`CSP allows unsafe-inline outside style-src-attr: ${policy}`);
}

const headersPath = join(dir, '_headers');
const headers = await readFile(headersPath, 'utf8');
const placeholder = 'Content-Security-Policy: __CSP__';
if (headers.split(placeholder).length !== 2)
	fail(`_headers must contain "${placeholder}" exactly once`);
const full = [policy.replace(/;\s*$/, ''), ...headerOnlyDirectives].join('; ');
await writeFile(headersPath, headers.replace(placeholder, `Content-Security-Policy: ${full}`));
console.log(`postbuild: CSP written to ${headersPath}`);

async function* files(root) {
	for (const entry of await readdir(root, { withFileTypes: true })) {
		const path = join(root, entry.name);
		if (entry.isDirectory()) yield* files(path);
		else yield path;
	}
}

if (!mock) {
	// Strings that only exist in src/lib/mock. Any hit means the mock leaked into production.
	const markers = ['__OXARIUM_API_MOCK__', 'mock-setup-token', 'oxarium-mock-db'];
	let scanned = 0;
	for await (const file of files(dir)) {
		if (!/\.(js|html|json|css|map)$/.test(file)) continue;
		scanned++;
		const text = await readFile(file, 'utf8');
		const hit = markers.find((marker) => text.includes(marker));
		if (hit) fail(`mock code found in production output: ${file} contains "${hit}"`);
	}
	console.log(`postbuild: ${scanned} files scanned, no mock code in ${dir}`);
} else {
	await writeFile(
		join(dir, 'MOCK-BUILD-DO-NOT-DEPLOY.txt'),
		'This build serves an in-browser mock API. It is for local testing only.\n'
	);
}

/**
 * Runs in the page, as preload.js, before the app's code arrives. SvelteKit's page shell preloads
 * only the app's entry: it then loads the root layout and error page, and only after those the
 * layouts and page of the address. On a slow connection each step is a round trip. This asks for
 * all of them at once. A wrong guess (a route matcher says no) only fetches files early.
 */
function preloadRoute(table) {
	var asked = {};
	function ask(node) {
		(table.nodes[node] || []).forEach(function (file) {
			if (asked[file]) return;
			asked[file] = true;
			var link = document.createElement('link');
			link.rel = 'modulepreload';
			link.href = '/_app/immutable/' + table.files[file];
			document.head.appendChild(link);
		});
	}
	table.always.forEach(ask);
	for (var i = 0; i < table.routes.length; i++) {
		if (!new RegExp(table.routes[i][0]).test(location.pathname)) continue;
		table.routes[i][1].forEach(ask);
		break;
	}
}

/**
 * The files each route node imports. A node lists only what the nodes above it in a route have
 * not listed (a page under its layouts), and nobody lists what the page shell already preloads.
 */
async function routeTable() {
	const OUT = '.svelte-kit/output/server';
	const manifest = await readFile(join(OUT, 'manifest-full.js'), 'utf8');
	const shell = [...html.matchAll(/rel="modulepreload" href="\/([^"]+)"/g)].map(([, path]) => path);
	const imports = async (node) => {
		const source = await readFile(join(OUT, `nodes/${node}.js`), 'utf8');
		return JSON.parse(source.match(/export const imports = (\[[^\]]*\])/)?.[1] ?? '[]');
	};
	const files = [];
	const index = new Map();
	const nodes = {};
	/** Gives `node` the files in its imports that `seen` lacks, and adds them to `seen`. */
	const use = async (node, seen) => {
		const own = [];
		for (const file of await imports(node)) {
			if (seen.has(file)) continue;
			seen.add(file);
			if (!file.startsWith('_app/immutable/')) fail(`unexpected file of node ${node}: ${file}`);
			if (!index.has(file)) index.set(file, files.push(file.slice('_app/immutable/'.length)) - 1);
			own.push(index.get(file));
		}
		const before = nodes[node];
		if (before && before.join() !== own.join())
			fail(`node ${node} sits under different layouts in two routes`);
		nodes[node] = own;
	};
	// The root layout and the error page: SvelteKit waits for both before it looks at the address.
	const always = new Set(shell);
	await use(0, always);
	await use(1, always);
	const routes = [];
	for (const [, pattern, layouts, leaf] of manifest.matchAll(
		/pattern: \/(.+)\/,\n[\s\S]*?page: \{ layouts: \[([^\]]*)\], errors: \[[^\]]*\], leaf: (\d+) \}/g
	)) {
		const chain = [...layouts.split(',').filter(Boolean).map(Number), Number(leaf)].filter(
			(node) => node > 1
		);
		const seen = new Set(always);
		for (const node of chain) await use(node, seen);
		routes.push([pattern, chain]);
	}
	if (routes.length === 0) fail('no routes found in the build manifest');
	return { files, nodes, always: [0, 1], routes };
}

const table = await routeTable();
const preloadPath = join(dir, 'preload.js');
const preload = `(${preloadRoute.toString()})(${JSON.stringify(table)});\n`;
await writeFile(preloadPath, preload);
// The adapter compressed the empty file before this ran: compress the real one.
if (existsSync(`${preloadPath}.br`))
	await writeFile(
		`${preloadPath}.br`,
		brotliCompressSync(preload, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
	);
if (existsSync(`${preloadPath}.gz`))
	await writeFile(`${preloadPath}.gz`, gzipSync(preload, { level: 9 }));
console.log(
	`postbuild: ${table.routes.length} routes, ${table.files.length} files to preload, written to ${preloadPath}`
);
