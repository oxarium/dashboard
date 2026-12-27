/**
 * The hero of the public README and the card shown when its link is shared: a small page drawn
 * with the console's own fonts, paper and prints (served by the build), rendered by
 * readme-shots.e2e.ts. `shot` is the console's Today page as a data URL.
 *
 * Two compositions: `ledger` sets the headline flush left with the console running out of the
 * right and the lower edge; `horizon` centres everything over the console, the volcano behind its
 * upper edge.
 */
export type Composition = 'ledger' | 'horizon';
export type Theme = 'light' | 'dark';

export const HEADLINE = ['Your entire infra', 'on one tiny server'];
export const LINE = ['Apps, Postgres, auth and payments.', 'Your agents deploy, you approve.'];

// The ox mark of Logo.svelte, in ink.
const MARK = `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" aria-hidden="true"><path d="M5 4.5c.5 6 4.6 9.4 11 9.4s10.5-3.4 11-9.4"/><circle cx="16" cy="21.2" r="7.3"/></svg>`;

const BASE = `
@font-face { font-family: 'Outfit'; src: url('/fonts/outfit-wght-400-600-latin.woff2') format('woff2'); font-weight: 400 600; }
@font-face { font-family: 'Geist Serif'; src: url('/fonts/geist-serif-400-latin.woff2') format('woff2'); font-weight: 400; }
:root {
	--paper: #f4f1ea; --ink: #211d18; --graphite: #655e54; --line: #d1cec7; --sheet: #fffefc;
	--tile: url('/paper/paper-light.webp'); --blend: multiply; --shade: 41 33 24;
	--grain: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.13 0 0 0 0 0.11 0 0 0 0 0.09 0 0 0 0.09 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E");
}
.dark {
	--paper: #24201b; --ink: #ece9e2; --graphite: #a69e93; --line: #524e48; --sheet: #3a3630;
	--tile: url('/paper/paper-dark.webp'); --blend: screen; --shade: 0 0 0;
	--grain: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 0.96 0 0 0 0 0.9 0 0 0 0.06 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E");
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body {
	position: relative; overflow: hidden; color: var(--ink);
	background-color: var(--paper); background-image: var(--grain), var(--tile);
	background-blend-mode: normal, var(--blend);
	font-family: 'Outfit', sans-serif; -webkit-font-smoothing: antialiased;
}
.brand { position: absolute; display: flex; align-items: center; font-weight: 600; letter-spacing: -0.01em; }
.brand svg { flex: none; }
h1 { position: absolute; margin: 0; font-family: 'Geist Serif', serif; font-weight: 400; letter-spacing: -0.025em; line-height: 1.02; text-wrap: balance; }
h1 span { display: block; }
p { position: absolute; margin: 0; color: var(--graphite); line-height: 1.3; text-wrap: balance; }
.print { position: absolute; pointer-events: none;
  /* The print's lower edge melts into the paper instead of stopping at a line. */
  mask-image: linear-gradient(to bottom, #000 62%, transparent 96%); }
.print img { display: block; width: 100%; height: auto; }
.dark .print img { opacity: 0.5; filter: brightness(1.6) saturate(0.85); }
.sheet {
	position: absolute; overflow: hidden; background: var(--sheet);
	border: 2px solid var(--line);
	box-shadow: 0 4px 12px -4px rgb(var(--shade) / 0.1), 0 28px 64px -24px rgb(var(--shade) / 0.22);
}
.sheet img { display: block; width: 100%; height: auto; }
`;

// 2400 wide. Sizes for a picture shown 360 px wide: the headline 208 px (31 px there), the line 72 px (11 px).
// The console runs out of the lower edge only: nothing of it is cut at the sides.
const LAYOUT: Record<Composition, string> = {
	ledger: `
body { width: 2400px; height: 1540px; }
.brand { left: 160px; top: 110px; gap: 26px; font-size: 64px; }
.brand svg { width: 64px; height: 64px; }
h1 { left: 150px; top: 230px; font-size: 208px; }
p { left: 160px; top: 696px; width: 1800px; font-size: 72px; }
.print { right: -150px; top: 490px; width: 1600px; }
.sheet { left: 240px; top: 960px; width: 2000px; border-radius: 28px; }
`,
	horizon: `
body { width: 2400px; height: 1500px; }
.brand { left: 0; right: 0; top: 110px; justify-content: center; gap: 24px; font-size: 60px; }
.brand svg { width: 60px; height: 60px; }
h1 { left: 0; right: 0; top: 230px; text-align: center; font-size: 208px; }
p { left: 0; right: 0; top: 696px; margin: 0 auto; width: 1500px; text-align: center; font-size: 72px; }
.print { right: -80px; top: 560px; width: 1800px; }
.sheet { left: 220px; top: 940px; width: 1960px; border-radius: 28px; }
`
};

// 1280 x 640, the card of a shared link.
const CARD = `
body { width: 1280px; height: 640px; }
.brand { left: 72px; top: 52px; gap: 14px; font-size: 30px; }
.brand svg { width: 30px; height: 30px; }
h1 { left: 67px; top: 108px; font-size: 92px; }
p { left: 72px; top: 316px; width: 900px; font-size: 32px; }
.print { right: -40px; top: 150px; width: 860px; }
.sheet { left: 120px; top: 436px; width: 1088px; border-radius: 16px; border-width: 1.5px; }
`;

export function heroHtml(o: {
	composition: Composition | 'card';
	theme: Theme;
	shot: string;
}): string {
	const layout = o.composition === 'card' ? CARD : LAYOUT[o.composition];
	return `<!doctype html><html lang="en" class="${o.theme}"><head><meta charset="utf-8"><style>${BASE}${layout}</style></head>
<body>
<div class="print"><img src="/art/volcano-1600.webp" alt=""></div>
<div class="brand">${MARK}<span>Oxarium</span></div>
<h1>${HEADLINE.map((line) => `<span>${line}</span>`).join('')}</h1>
<p>${LINE.join('<br>')}</p>
<div class="sheet"><img src="${o.shot}" alt=""></div>
</body></html>`;
}
