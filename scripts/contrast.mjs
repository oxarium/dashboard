// Checks the colour tokens in src/routes/layout.css against WCAG 2.1 AA.
//   node scripts/contrast.mjs
// Text pairs need 4.5:1, non-text pairs (input borders, focus rings, status dots) 3:1.
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../src/routes/layout.css', import.meta.url), 'utf8');

/** Every block of a selector, merged (the generated palette, then the roles that name it). */
function block(selector) {
	const tokens = {};
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const pattern = new RegExp(`^${escaped} \\{\\n([\\s\\S]*?)\\n\\}`, 'gm');
	for (const [, body] of css.matchAll(pattern))
		for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) tokens[m[1]] = m[2].trim();
	return tokens;
}
const light = block(':root');
const dark = { ...light, ...block('.dark') };

function resolve(tokens, value, depth = 0) {
	const ref = /^var\((--[\w-]+)\)$/.exec(value);
	if (!ref) return value;
	if (depth > 8 || !(ref[1] in tokens)) throw new Error(`cannot resolve ${value}`);
	return resolve(tokens, tokens[ref[1]], depth + 1);
}
function luminance(hex) {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

// [foreground, background, minimum]
const PAIRS = [
	['--gray-12', '--surface', 4.5],
	['--gray-12', '--canvas', 4.5],
	['--gray-11', '--surface', 4.5],
	['--gray-11', '--canvas', 4.5],
	['--gray-11', '--gray-2', 4.5],
	['--gray-11', '--gray-3', 4.5],
	['--gray-11', '--card', 4.5],
	['--gray-11', '--popover', 4.5],
	['--placeholder', '--surface', 4.5],
	['--placeholder', '--gray-2', 4.5],
	['--primary-foreground', '--accent-9', 4.5],
	['--primary-foreground', '--accent-10', 4.5],
	['--accent-text', '--surface', 4.5],
	['--accent-text', '--canvas', 4.5],
	['--accent-text', '--card', 4.5],
	['--accent-text', '--accent-subtle', 4.5],
	['--danger-text', '--surface', 4.5],
	['--danger-text', '--card', 4.5],
	['--danger-text', '--danger-subtle', 4.5],
	['#ffffff', '--danger', 4.5],
	['--success-text', '--surface', 4.5],
	['--success-text', '--card', 4.5],
	['--success-text', '--success-subtle', 4.5],
	['--warning-text', '--surface', 4.5],
	['--warning-text', '--card', 4.5],
	['--warning-text', '--warning-subtle', 4.5],
	['--input', '--surface', 3],
	['--input', '--card', 3],
	['--ring', '--surface', 3],
	['--ring', '--canvas', 3],
	['--success-solid', '--card', 3],
	['--warning-solid', '--card', 3],
	['--danger', '--card', 3],
	['--gray-11', '--sheet', 4.5],
	['--gray-11', '--success-subtle', 4.5],
	['--gray-11', '--warning-subtle', 4.5],
	['--gray-11', '--danger-subtle', 4.5],
	['--moss', '--paper', 3],
	['--amber', '--paper', 3],
	['--red', '--paper', 3],
	['--moss', '--sheet', 3],
	['--amber', '--sheet', 3],
	['--red', '--sheet', 3],
	// The brand colour: links and the selected item, on every ground they sit on.
	['--accent-text', '--sheet', 4.5],
	['--accent-text', '--gray-2', 4.5],
	['--accent-text', '--gray-3', 4.5],
	['--gray-12', '--accent-subtle', 4.5],
	['--gray-11', '--accent-subtle', 4.5],
	['--brand', '--paper', 3],
	['--brand', '--sheet', 3],
	['--brand', '--paper-deep', 3],
	['--accent-text', '--paper-deep', 4.5],
	['--gray-11', '--paper-deep', 4.5],
	['--gray-12', '--paper-deep', 4.5],
	['--primary-foreground', '--accent-9', 4.5],
	// Identity hues: a monogram's letter on its own tint, an icon on the ground.
	['--id-sea-text', '--id-sea-subtle', 4.5],
	['--id-sea-text', '--paper', 4.5],
	['--id-sea-text', '--sheet', 4.5],
	['--id-sea', '--paper', 3],
	['--id-sea', '--sheet', 3],
	['--id-violet-text', '--id-violet-subtle', 4.5],
	['--id-violet-text', '--paper', 4.5],
	['--id-violet-text', '--sheet', 4.5],
	['--id-violet', '--paper', 3],
	['--id-violet', '--sheet', 3],
	['--id-magenta-text', '--id-magenta-subtle', 4.5],
	['--id-magenta-text', '--paper', 4.5],
	['--id-magenta-text', '--sheet', 4.5],
	['--id-magenta', '--paper', 3],
	['--id-magenta', '--sheet', 3]
];

let failed = 0;
for (const [name, tokens] of [
	['light', light],
	['dark', dark]
]) {
	for (const [fg, bg, min] of PAIRS) {
		const value = ratio(resolve(tokens, tokens[fg] ?? fg), resolve(tokens, tokens[bg] ?? bg));
		const ok = value >= min;
		if (!ok) failed += 1;
		if (!ok || process.argv.includes('--all'))
			console.log(
				`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(10)} ${fg} on ${bg}: ${value.toFixed(2)} (min ${min})`
			);
	}
}
console.log(
	failed ? `${failed} pair(s) below the minimum` : `contrast: ${PAIRS.length * 4} pairs pass`
);
process.exit(failed ? 1 : 0);
