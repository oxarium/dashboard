// Post-build checks and header generation.
//   node scripts/postbuild.mjs <dir> [--mock]
// 1. Copies the CSP that SvelteKit wrote into <dir>/index.html (with the hash of its inline
//    bootstrap script) into <dir>/_headers, adding header-only directives (frame-ancestors).
// 2. For production builds, fails if any trace of the development mock made it into the output.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
