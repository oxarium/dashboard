// Per-route JavaScript/CSS cost of the last build (gzip, level 9).
//   npm run build && npm run size
// A route's cost = client entry + its layouts + its page, each with all static imports,
// counted once. This is what the browser downloads on a cold load of that route.
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const OUT = '.svelte-kit/output';
const manifest = await readFile(join(OUT, 'server/manifest-full.js'), 'utf8');

const entryImports = JSON.parse(
	manifest.match(/client: \{[^}]*?imports:(\[[^\]]*\])/)?.[1] ?? 'null'
);
if (!entryImports) throw new Error('client entry imports not found; run `npm run build` first');

const routes = [
	...manifest.matchAll(
		/id: "([^"]+)",[\s\S]*?page: \{ layouts: \[([^\]]*)\], errors: \[[^\]]*\], leaf: (\d+) \}/g
	)
].map(([, id, layouts, leaf]) => ({
	id,
	nodes: [...layouts.split(',').filter(Boolean).map(Number), Number(leaf)]
}));

const nodeCache = new Map();
async function nodeAssets(index) {
	if (!nodeCache.has(index)) {
		const source = await readFile(join(OUT, `server/nodes/${index}.js`), 'utf8');
		const list = (name) =>
			JSON.parse(source.match(new RegExp(`export const ${name} = (\\[[^\\]]*\\])`))?.[1] ?? '[]');
		nodeCache.set(index, { js: list('imports'), css: list('stylesheets') });
	}
	return nodeCache.get(index);
}

const sizeCache = new Map();
async function gz(file) {
	if (!sizeCache.has(file)) {
		const bytes = await readFile(join(OUT, 'client', file));
		sizeCache.set(file, { raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length });
	}
	return sizeCache.get(file);
}

async function measure(nodes) {
	const js = new Set(entryImports);
	const css = new Set();
	for (const node of nodes) {
		const assets = await nodeAssets(node);
		assets.js.forEach((f) => js.add(f));
		assets.css.forEach((f) => css.add(f));
	}
	const sum = async (files) => {
		let raw = 0;
		let gzip = 0;
		for (const file of files) {
			const s = await gz(file);
			raw += s.raw;
			gzip += s.gzip;
		}
		return { raw, gzip, files: files.size };
	};
	return { js: await sum(js), css: await sum(css) };
}

const kb = (n) => (n / 1024).toFixed(1).padStart(6);
const rows = [];
for (const route of routes) rows.push({ route: route.id, ...(await measure(route.nodes)) });

const shell = await measure([0, 2]);
console.log('route'.padEnd(44), '  JS gz', '  JS raw', ' CSS gz', 'files');
for (const row of rows) {
	console.log(
		row.route.padEnd(44),
		kb(row.js.gzip),
		' ',
		kb(row.js.raw),
		kb(row.css.gzip),
		String(row.js.files).padStart(5)
	);
}
console.log('-'.repeat(80));
console.log(
	'app shell (entry + root + (app) layouts)'.padEnd(44),
	kb(shell.js.gzip),
	' ',
	kb(shell.js.raw),
	kb(shell.css.gzip)
);
const worst = rows.reduce((a, b) => (b.js.gzip > a.js.gzip ? b : a));
console.log(`largest route: ${worst.route} ${kb(worst.js.gzip).trim()} KB gzip`);
