// Generates the colour tokens of src/routes/layout.css (between the theme:start/theme:end marks).
//   node scripts/theme.mjs          rewrite the block
//   node scripts/theme.mjs --check  fail when the block is out of date
//
// Inputs: the base pair (paper and ink), the three state colours, the brand colour (the warm
// terracotta the owner chose on 2026-12-16), the identity hues, and the contrast of the dark
// theme. Everything else is a step between paper and ink in OKLCH, so light and dark hold the
// same roles: dark swaps the two ends (ink becomes the ground, paper the text) and mirrors every
// lightness in between.
//
// One colour, one meaning (contract/docs/design/DIRECTION.md): the brand colour is what can be
// pressed or is selected; moss, amber and red are state (red leans crimson and amber ochre, so
// neither reads as the terracotta brand); the identity hues say which thing something is and
// never sit on a control.
import { readFile, writeFile } from 'node:fs/promises';

// Warm paper: the page is uncoated stock, the cards on it are white sheets.
const BASE = { paper: '#f4f1ea', ink: '#211d18', graphite: '#655e54', hairline: '#e4ded3' };
const STATE = { moss: '#2f7a4f', amber: '#a87414', red: '#b5263c' };
const BRAND = '#c9542c';
const IDENTITY = { sea: '#0b6f78', violet: '#6541c9', magenta: '#a82a70' };
/** OKLCH lightness of the dark ground and of the dark text: their distance is the contrast. */
const DARK = { ground: 0.245, text: 0.935 };
/**
 * At night the paper's fibres are screened over it (`--paper-blend: screen`), which lifts the page
 * about 4 % of the way to white: #24201b is drawn as 45,41,36. A card is judged against the paper
 * as drawn, and stands at least this far off it, texture included (the light theme: 1.22).
 */
const DARK_TILE_LIFT = 0.041;
const CARD_ON_PAPER = 1.2;

// ---------------------------------------------------------------- colour maths (OKLab, sRGB)
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function rgb(hex) {
	return [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
}
function lab(hex) {
	const [r, g, b] = rgb(hex);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
	];
}
function linear([L, a, b]) {
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
	];
}
/** OKLab to hex; a colour outside sRGB loses chroma until it fits. */
function hex(color) {
	let [L, a, b] = color;
	for (let i = 0; i < 40; i++) {
		const channels = linear([L, a, b]);
		if (channels.every((c) => c >= -0.0005 && c <= 1.0005)) {
			return `#${channels
				.map((c) =>
					Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, c))))) * 255)
						.toString(16)
						.padStart(2, '0')
				)
				.join('')}`;
		}
		a *= 0.95;
		b *= 0.95;
	}
	throw new Error(`out of gamut: ${color}`);
}
const mix = (x, y, t) => x.map((v, i) => v + (y[i] - v) * t);
const withL = ([, a, b], L) => [L, a, b];
function luminance(value) {
	const [r, g, b] = rgb(value);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** The colour a ground is drawn as once a lift of `amount` is screened over it. */
function screened(value, amount) {
	const channels = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
	return `#${channels
		.map((c) =>
			Math.round((1 - (1 - c) * (1 - amount)) * 255)
				.toString(16)
				.padStart(2, '0')
		)
		.join('')}`;
}
function ratio(x, y) {
	const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
	return (hi + 0.05) / (lo + 0.05);
}
/** Moves a colour's lightness (down on a light ground, up on a dark one) until it reads. */
function readable(color, grounds, minimum, step) {
	let c = [...color];
	for (let i = 0; i < 200; i++) {
		const value = hex(c);
		if (grounds.every((ground) => ratio(value, ground) >= minimum)) return value;
		c = withL(c, c[0] + step);
	}
	throw new Error('no readable lightness');
}

// ---------------------------------------------------------------- the two themes
const paper = lab(BASE.paper);
const ink = lab(BASE.ink);
/** Position of a lightness between paper (0) and ink (1). */
const position = (L) => (paper[0] - L) / (paper[0] - ink[0]);

/** A neutral at `t` between paper and ink. Dark: the ends swap, the lightness mirrors. */
function neutral(t, dark) {
	if (!dark) return mix(paper, ink, t);
	const [, a, b] = mix(ink, paper, t);
	return [DARK.ground + (DARK.text - DARK.ground) * t, a, b];
}

// Steps of the neutral ramp as positions between paper and ink (1 fill … 12 text).
const STEPS = [0, 0.024, 0.05, 0.078, 0.108, 0.145, 0.2, 0.3, 0.47, 0.54];

function theme(dark, brandSource = BRAND) {
	const n = (t) => hex(neutral(t, dark));
	const ground = n(0);
	// The sidebar lies on deeper paper than the page; cards are a lighter sheet on top.
	const deep = n(dark ? -0.03 : 0.028);
	// Dark: a clear step above the paper as drawn, so a card never seems to lie on the page itself.
	let sheetAt = 0.05;
	if (dark) {
		const drawn = screened(ground, DARK_TILE_LIFT);
		while (ratio(n(sheetAt), drawn) < CARD_ON_PAPER) sheetAt += 0.005;
	}
	const sheet = dark ? n(sheetAt) : '#fffefc';
	const ramp = STEPS.map(n);
	const fills = [ground, deep, sheet, ramp[1], ramp[2]];
	const text = n(1);
	// Secondary text: graphite in its own hue, moved only as far as it takes to read on a hover fill.
	const g = lab(BASE.graphite);
	const graphite = readable(
		dark ? withL(g, DARK.ground + (DARK.text - DARK.ground) * position(g[0])) : g,
		fills,
		4.5,
		dark ? 0.004 : -0.004
	);
	// Dark: the edge is a step above the card, so it shows against the card and the paper alike.
	const hairline = dark ? n(sheetAt + 0.075) : BASE.hairline;
	const lineStrong = dark ? n(sheetAt + 0.13) : n(position(lab(BASE.hairline)[0]) + 0.07);
	// Borders of controls need 3:1 against what they sit on.
	const control = readable(neutral(0.42, dark), [ground, sheet], 3, dark ? 0.004 : -0.004);

	const state = (source) => {
		const base = lab(source);
		// Dark: the same hue, lifted to where a dot is as loud as it is on paper.
		const solidLab = dark ? withL([base[0], base[1] * 0.85, base[2] * 0.85], 0.72) : base;
		const solid = hex(solidLab);
		// A tinted fill: as much of the state as secondary text can still be read on.
		let subtle;
		for (let t = dark ? 0.16 : 0.1; t > 0; t -= 0.005) {
			subtle = hex(mix(lab(ground), solidLab, t));
			if (ratio(graphite, subtle) >= 4.5) break;
		}
		const line = hex(mix(lab(ground), solidLab, dark ? 0.42 : 0.38));
		const read = readable(solidLab, [...fills, subtle], 4.5, dark ? 0.004 : -0.004);
		return { solid, subtle, line, text: read };
	};
	const moss = state(STATE.moss);
	const amber = state(STATE.amber);
	const red = state(STATE.red);
	// A solid red button carries white text in both themes, and still stands out from the ground.
	let button = lab(STATE.red);
	if (dark) {
		// It stands off the page and off a card (the lighter of the two grounds in dark), as far as
		// its white text still reads: the words come first, so the lift stops at 4.5:1.
		for (
			let i = 0;
			i < 100 && Math.min(ratio(hex(button), ground), ratio(hex(button), sheet)) < 3.05;
			i++
		) {
			const lifted = withL(button, button[0] + 0.004);
			if (ratio('#ffffff', hex(lifted)) < 4.5) break;
			button = lifted;
		}
		if (ratio('#ffffff', hex(button)) < 4.5) throw new Error('no red for the solid button');
		if (ratio(hex(button), ground) < 3) throw new Error('the solid red is lost on the page');
	}

	const identity = Object.fromEntries(
		Object.entries(IDENTITY).flatMap(([name, source]) => {
			const hue = state(source);
			return [
				[`id-${name}`, hue.solid],
				[`id-${name}-text`, hue.text],
				[`id-${name}-subtle`, hue.subtle]
			];
		})
	);

	return {
		paper: ground,
		'paper-deep': deep,
		sheet,
		ink: text,
		graphite,
		hairline,
		'gray-1': ramp[0],
		'gray-2': ramp[1],
		'gray-3': ramp[2],
		'gray-4': ramp[3],
		'gray-5': ramp[4],
		'gray-6': ramp[5],
		'gray-7': ramp[6],
		'gray-8': ramp[7],
		'gray-9': ramp[8],
		'gray-10': ramp[9],
		'gray-11': 'var(--graphite)',
		'gray-12': 'var(--ink)',
		'line-strong': lineStrong,
		control,
		'ink-hover': n(dark ? 0.9 : 0.88),
		moss: moss.solid,
		'moss-text': moss.text,
		'moss-subtle': moss.subtle,
		amber: amber.solid,
		'amber-text': amber.text,
		'amber-subtle': amber.subtle,
		'amber-line': amber.line,
		red: red.solid,
		'red-text': red.text,
		'red-subtle': red.subtle,
		'red-button': hex(button),
		...brand(brandSource, dark, state, ground),
		...identity
	};
}

/**
 * The brand colour's roles. `brand` marks (focus ring, a chart's first series, the current tab's
 * line), `brand-text` reads on every ground, `brand-subtle` tints the selected, and the solid
 * button carries white text, hovered too. Dark lifts the fill until it stands off the ground,
 * as far as white text still reads on it.
 */
function brand(source, dark, state, ground) {
	const hue = state(source);
	let fill = lab(source);
	for (let i = 0; i < 100 && ratio('#ffffff', hex(fill)) < 4.5; i++)
		fill = withL(fill, fill[0] - 0.004);
	if (dark) {
		for (let i = 0; i < 100 && ratio(hex(fill), ground) < 3.05; i++) {
			const next = withL(fill, fill[0] + 0.004);
			if (ratio('#ffffff', hex(next)) < 4.5) break;
			fill = next;
		}
	}
	if (ratio('#ffffff', hex(fill)) < 4.5) throw new Error(`no solid button for ${source}`);
	return {
		brand: hue.solid,
		'brand-text': hue.text,
		'brand-subtle': hue.subtle,
		'brand-line': hue.line,
		'brand-button': hex(fill),
		'brand-button-hover': hex(withL(fill, fill[0] - 0.05))
	};
}

function block(selector, tokens, scheme) {
	const lines = Object.entries(tokens).map(([name, value]) => `\t--${name}: ${value};`);
	return `${selector} {\n\tcolor-scheme: ${scheme};\n${lines.join('\n')}\n}`;
}
const generated = [block(':root', theme(false), 'light'), block('.dark', theme(true), 'dark')].join(
	'\n'
);

const file = new URL('../src/routes/layout.css', import.meta.url);
const css = await readFile(file, 'utf8');
const START = '/* theme:start (node scripts/theme.mjs) */';
const END = '/* theme:end */';
const from = css.indexOf(START);
const to = css.indexOf(END);
if (from < 0 || to < 0) throw new Error('theme marks not found in layout.css');
const next = `${css.slice(0, from + START.length)}\n${generated}\n${css.slice(to)}`;
if (process.argv.includes('--check')) {
	if (next !== css) {
		console.error('theme: layout.css is out of date. Run `node scripts/theme.mjs`.');
		process.exit(1);
	}
	console.log('theme: up to date');
} else {
	await writeFile(file, next);
	console.log(generated);
}
