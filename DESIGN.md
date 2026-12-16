---
name: Oxarium console
description: The signed-in console of Oxarium, kept like a ledger on good paper.
colors:
  paper: '#f4f1ea'
  paper-deep: '#edeae3'
  sheet: '#fffefc'
  ink: '#211d18'
  graphite: '#655e54'
  hairline: '#e4ded3'
  line-strong: '#d1cec7'
  control: '#8f8b85'
  well: '#eeebe4'
  quiet-fill: '#e8e5de'
  terracotta: '#c65129'
  terracotta-deep: '#b54216'
  terracotta-text: '#b34014'
  terracotta-ring: '#c9542c'
  terracotta-wash: '#f2e2d7'
  terracotta-edge: '#e9b7a3'
  moss: '#2f7a4f'
  moss-text: '#277348'
  moss-wash: '#e0e5d9'
  ochre: '#a87414'
  ochre-text: '#8b5e02'
  ochre-wash: '#ede4d6'
  ochre-edge: '#d8c1a0'
  crimson: '#b5263c'
  crimson-wash: '#f1ded7'
  id-sea: '#0b6f78'
  id-violet: '#6541c9'
  id-magenta: '#a82a70'
typography:
  greeting:
    fontFamily: "'Geist Serif', 'Geist Serif Fallback', ui-serif, Georgia, serif"
    fontSize: '48px'
    fontWeight: 400
    lineHeight: '54px'
    letterSpacing: '-0.025em'
  page-title:
    fontFamily: "'Geist Serif', 'Geist Serif Fallback', ui-serif, Georgia, serif"
    fontSize: '2.5rem'
    fontWeight: 400
    lineHeight: '3rem'
    letterSpacing: '-0.02em'
  stat:
    fontFamily: "'Geist Serif', 'Geist Serif Fallback', ui-serif, Georgia, serif"
    fontSize: '34px'
    fontWeight: 400
    lineHeight: '40px'
    letterSpacing: '-0.02em'
  notice-title:
    fontFamily: "'Geist Serif', 'Geist Serif Fallback', ui-serif, Georgia, serif"
    fontSize: '20px'
    fontWeight: 400
    lineHeight: '28px'
    letterSpacing: '-0.01em'
  lead:
    fontFamily: "'Outfit', 'Outfit Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '15px'
    fontWeight: 400
    lineHeight: '24px'
  card-title:
    fontFamily: "'Outfit', 'Outfit Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '15px'
    fontWeight: 600
    lineHeight: '20px'
  body:
    fontFamily: "'Outfit', 'Outfit Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '14px'
    fontWeight: 400
    lineHeight: '20px'
    fontFeature: "'tnum'"
  secondary:
    fontFamily: "'Outfit', 'Outfit Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '13px'
    fontWeight: 400
    lineHeight: '20px'
  label:
    fontFamily: "'Outfit', 'Outfit Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '12px'
    fontWeight: 500
    lineHeight: '16px'
  nav-group:
    fontFamily: "'Outfit', 'Outfit Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '11px'
    fontWeight: 500
    lineHeight: '16px'
    letterSpacing: '0.14em'
  nav-item:
    fontFamily: "'Outfit', 'Outfit Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '15px'
    fontWeight: 400
    lineHeight: '20px'
  mono:
    fontFamily: "'Geist Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace"
    fontSize: '13px'
    fontWeight: 400
    lineHeight: '20px'
    fontFeature: "'zero'"
rounded:
  sm: '6px'
  md: '8px'
  lg: '12px'
  xl: '14px'
  2xl: '16px'
  full: '9999px'
spacing:
  edge: '24px'
  edge-wide: '32px'
  card-x: '20px'
  card-x-wide: '24px'
  card-y: '16px'
  stack: '24px'
  section: '32px'
components:
  button-primary:
    backgroundColor: '{colors.terracotta}'
    textColor: '#ffffff'
    typography: '{typography.body}'
    rounded: '{rounded.md}'
    padding: '0 12px'
    height: '32px'
  button-primary-hover:
    backgroundColor: '{colors.terracotta-deep}'
  button-outline:
    backgroundColor: '{colors.sheet}'
    textColor: '{colors.ink}'
    rounded: '{rounded.md}'
    padding: '0 12px'
    height: '32px'
  button-outline-hover:
    backgroundColor: '{colors.well}'
  button-ghost-hover:
    backgroundColor: '{colors.quiet-fill}'
  button-destructive:
    backgroundColor: '{colors.sheet}'
    textColor: '{colors.crimson}'
    rounded: '{rounded.md}'
    height: '32px'
  card:
    backgroundColor: '{colors.sheet}'
    textColor: '{colors.ink}'
    rounded: '{rounded.lg}'
    padding: '20px'
  nav-item:
    textColor: '{colors.ink}'
    typography: '{typography.nav-item}'
    rounded: '{rounded.full}'
    padding: '0 12px'
    height: '40px'
  nav-item-current:
    backgroundColor: '{colors.terracotta}'
    textColor: '#ffffff'
  nav-item-current-hover:
    backgroundColor: '{colors.terracotta-deep}'
  meter-fill:
    backgroundColor: '{colors.terracotta}'
    rounded: '{rounded.full}'
    height: '4px'
  meter-fill-over:
    backgroundColor: '{colors.ochre}'
  segmented-track:
    backgroundColor: '{colors.quiet-fill}'
    rounded: '10px'
    padding: '3px'
  segmented-pick-current:
    backgroundColor: '{colors.sheet}'
    textColor: '{colors.ink}'
    rounded: '{rounded.md}'
    padding: '4px 12px'
  table-card-head:
    backgroundColor: '{colors.well}'
    height: '40px'
  table-card-row:
    height: '56px'
  notice-banner:
    backgroundColor: '{colors.terracotta-wash}'
    textColor: '{colors.ink}'
    rounded: '{rounded.xl}'
    padding: '20px 24px'
  state-pill-ok:
    backgroundColor: '{colors.moss-wash}'
    textColor: '{colors.moss-text}'
    rounded: '{rounded.full}'
    padding: '0 8px'
    height: '24px'
  state-pill-waiting:
    backgroundColor: '{colors.ochre-wash}'
    textColor: '{colors.ochre-text}'
    rounded: '{rounded.full}'
    padding: '0 8px'
    height: '24px'
  state-pill-broken:
    backgroundColor: '{colors.crimson-wash}'
    textColor: '{colors.crimson}'
    rounded: '{rounded.full}'
    padding: '0 8px'
    height: '24px'
---

# Design System: Oxarium console

<!-- Provenance: recorded after the build (dashboard at git a845dd2, finish verdict: ship) from the shipped code; refreshed from the shipped code after the owner's addenda 3 and 4 (fonts, paper tile, page art, sidebar, data patterns). dashboard/CLAUDE.md still says blue is primary; the shipped primary is terracotta and this file records that. The direction was pinned whole by the owner's words (order 34); no concept seed. PRODUCT.md was written from the owner's documents and still awaits the owner's confirmation. Light values are in the frontmatter; the dark theme ("the same paper at night") is in .impeccable/design.json. -->

## Overview

**Creative North Star: "The Ledger on Good Paper"**

The console greets you the way a well-kept ledger does: the day's state in one serif line, then the work. The ground is warm paper with a faint grain. The things you work with sit on it as white sheets with soft edges and a low, close shadow. Only what can be pressed and where you are carries the terracotta brand colour. Everything else is ink, graphite and hairline, so the one coloured thing on a screen is the thing to do.

The serif is kept for the few moments that stand alone: the greeting, a page's name, a figure that is read by itself. Everything you operate is set in a calm humanist sans, and anything you copy or type (an id, a key, a command) is in mono. State is never only a colour: moss, ochre and crimson always sit beside a word. Copy is short and in plain Indonesian or English. A layout that needs a tagline or helper sentence to make sense gets fixed instead.

Dark is the same paper at night (warm brown-black, never neutral grey or blue-black), with the terracotta lifted so it still reads. Light is the default, and dark follows the system setting. The system rejects the category default: a grey admin grid with a blue accent and a wall of metric tiles.

**Key Characteristics:**

- Warm paper ground with its own fibre tile and grain; white sheets on it; a deeper paper under the sidebar; the page as an inset panel.
- A terracotta halftone print of a Java landscape at the foot of every page, one scene per area.
- One brand hue (terracotta) for pressable and selected, for the bar of a quantity, and for the print; never for state.
- Geist Serif for the greeting, page names and lone figures; Outfit for everything operated; Geist Mono for ids and code.
- State as a dot or pill, always with its word.
- Tabular figures everywhere; numbers line up.

## Colors

A warm, low-chroma paper-and-ink palette with one terracotta brand colour and three earthy state hues. Every value is generated by `scripts/theme.mjs` and checked by `scripts/contrast.mjs` (text at least 4.5:1; control borders, focus rings and dots at least 3:1).

### Primary

- **Terracotta** (#c65129, the same in both themes): the filled button, the current sidebar item, the NEW badge, the notice's mark, the bars of a count chart and the fill of an allowance meter or share bar. Hover deepens to **Kiln Terracotta** (#b54216).
- **Terracotta Text** (#b34014 light, #eb8463 dark): links and brand-coloured words on paper.
- **Terracotta Ring** (#c9542c light, #eb8463 dark): the focus ring and the current tab's underline.
- **Terracotta Wash** (#f2e2d7) with **Terracotta Edge** (#e9b7a3): the tinted band of a notice and the console-wide strip.

### State

- **Moss** (#2f7a4f, text #277348, wash #e0e5d9): alive, done, all well.
- **Ochre** (#a87414, text #8b5e02, wash #ede4d6, edge #d8c1a0): waiting for you (approvals, offline, a step the account owes).
- **Crimson** (#b5263c, wash #f1ded7): broken, firing, destructive.

### Identity

- **Sea** (#0b6f78), **Violet** (#6541c9), **Magenta** (#a82a70), each with a pale wash: these belong to content (project monograms, icons, chart series after the first). They never mark state or action.

### Neutral

- **Paper** (#f4f1ea): the page panel, always with the paper tile and grain (see Paper below).
- **Deep Paper** (#edeae3): the shell behind the panel and the sidebar.
- **Sheet** (#fffefc): cards, popovers, the inspector.
- **Ink** (#211d18): text and the first chart series. **Graphite** (#655e54): secondary text, placeholders, inactive tabs.
- **Hairline** (#e4ded3): card borders and row rules. **Line Strong** (#d1cec7): outlined controls and overlays. **Control** (#8f8b85): input borders.
- A twelve-step warm gray ramp (`--gray-1` to `--gray-12`) supplies wells (gray-2), quiet fills and hovers (gray-3) and pointer-hover borders (gray-8).

### Named Rules

**The One Hue to Press Rule.** Terracotta means "you can press this" or "you are here". Since the owner's addenda it has exactly two further jobs: the bar of a quantity (count bars, allowance meters, share bars) and the halftone print under the page. It never marks state or identity, and never another ornament. Audit test: cover every terracotta pixel outside the bars and the print, and the screen should lose only its actions and its current place.

**The Word Beside the Colour Rule.** Moss, ochre and crimson only appear next to the word they mean ("3 waiting", "Alerts firing: 1"). Where a dot stands alone (a sidebar item that waits or is firing) its words are in the accessible name, and the status line at the sidebar's foot says them aloud.

**The Bar and Line Chart Rule.** A count is drawn as terracotta bars (`kind="bars"`, 3px radius, 55% for the points not under the pointer). Money and rates are a thin 1.5px line in gray-10 with no wash (`kind="line"`). Everything else is an ink area (`chart-1`, wash at 10%) and progress (First steps) is an ink bar on gray-4. Grid lines are dashed hairlines (`3 4`, the zero line solid); a limit is a dashed gray-11 line (`4 3`) kept inside the scale. Axis labels fall on even steps counted back from the newest point (`labelIndexes` in `charts/scale.ts`) and the y-axis ends on a round number (`niceScale`). State hues enter a chart only as a danger band or marker, and ochre only as a bar past its limit.

## Typography

**Display Font:** Geist Serif 400 (static regular), with the metric-matched 'Geist Serif Fallback' (Times New Roman, size-adjust 111.86%, ascent 89.84%, descent 26.37%) so the swap does not move the greeting. It is set only at weight 400, with tight negative tracking.
**UI Font:** Outfit, variable 400 to 600, with the metric-matched 'Outfit Fallback' (Arial, size-adjust 98.85%, ascent 101.17%, descent 26.3%).
**Mono Font:** Geist Mono, variable 400 to 600, with slashed zero (`'zero'`), used only for what is copied or typed: ids, slugs, keys, commands.

All three are OFL-1.1, self-hosted from `static/fonts` as Latin subsets built by `scripts/subset-fonts.sh` (Outfit from `@fontsource-variable/outfit`, the Geist pair from Vercel's `geist` package). `src/app.html` preloads Outfit and Geist Serif.

The whole body uses tabular figures (`font-variant-numeric: tabular-nums`).

### Hierarchy

- **Greeting** (Serif 400, 48px/54px, -0.025em; 34px/40px below 640px): the overview's one line of the day. Once per console.
- **Page title** (Serif 400, 40px/48px, -0.02em; 32px/40px below 640px; 24px/32px on a page that fills the screen): the page's or area's name.
- **Stat** (Serif 400, 34px/40px, -0.02em, tabular): a figure read by itself (Activity and StatRow cells, billing totals). The plan summary's plan name is the one larger figure (44px, leading 1, -0.02em). Step numerals and plan facts use the same serif at 28px/36px in gray-10 or ink.
- **Notice title** (Serif 400, 20px/28px, -0.01em): the headline of a news band.
- **Lead** (Sans 400, 15px/24px, graphite): the overview's numbers line, under a title. At most one sentence.
- **Card title** (Sans 600, 15px): the heading of a card or section.
- **Body** (Sans 400, 14px/20px): everything read. Weight 500 marks what a row is about; 600 marks where you are.
- **Secondary** (Sans 400, 13px/20px, graphite): meta, periods, comparisons ("Up 66% vs last week").
- **Label** (Sans 500, 12px/16px): pills and small counts.
- **Nav item** (Sans 400, 15px/20px; 500 when current): sidebar rows.
- **Group label** (Sans 500, 11px/16px, 0.14em tracking, uppercase, gray-11): sidebar group titles, and the name of a figure that is itself the heading (the plan summary's title over the plan name). Never a kicker over another heading.
- **Mono** (13px): ids and code, often in a well.

### Named Rules

**The Serif Stands Alone Rule.** The serif is used for a greeting, a page's name or a figure read by itself, and never for a label, a button, a table cell or a run of body text.

## Layout

- **Shell:** the deep-paper shell holds a 224px (w-56) sidebar and the page as an inset panel (8px margin top, right and bottom, 16px radius, hairline border, sheet shadow) from 1024px up. Below 1024px the sidebar is a drawer and a 48px bottom tab row appears. The sidebar can be hidden from the header's toggle, and then the panel takes the full width.
- **Top bar:** 56px, hairline beneath, holding the sidebar toggle, breadcrumb context, search (Ctrl K / ⌘K), theme and bell.
- **The edge:** one left edge (`--edge`, 24px, 32px from 1440px) where names, sections and rows all start. State dots hang 18px left of it, in the gutter.
- **Page grid:** `var(--edge) minmax(0, 76rem) minmax(var(--edge), 1fr)`, 24px top padding, 64px bottom. A page that fills the screen (a table, an editor) drops the grid and its name shrinks.
- **Rhythm:** cards pad 20px (24px from 640px) horizontally and 16px vertically. Card stacks are 24px apart, page sections 32px apart, and grid gaps inside a section are 12px. Rows are at least 44px tall, between hairlines.
- **Overview:** greeting, numbers line, then the actions row (filled primary, outlined secondary, state line pushed right). After that come the notice and First steps, and then a main column beside a 21rem aside from 1280px up.
- **Breakpoints:** 640px (sm), 768px (md), 1024px (lg, shell becomes inset), 1280px (xl, overview aside), 1440px (wider edge).
- **No layout shift:** metric-matched fallbacks, reserved min-heights on the numbers line and status row, skeletons the size of what they replace, and a page print whose box is sized in CSS.
- **Page foot:** every page ends in the print (see Page art). It sits behind the page's 64px bottom padding, so it never lies under text.

## Elevation & Depth

Depth is tonal first (deep paper, paper, sheet) and shadows are soft, close and warm-tinted. Light shadows use the ink-brown shade `rgb(41 33 24)`, and dark uses black at higher alpha. Nothing has a hard or offset shadow.

**Shadow Vocabulary:**

- **elev-xs** (`0 1px 1px rgb(41 33 24 / 0.03)`): buttons, the search field.
- **elev-sm** (`0 1px 2px rgb(41 33 24 / 0.04), 0 2px 6px -2px rgb(41 33 24 / 0.05)`): every card and the page panel; a sheet lying on paper.
- **elev-md / elev-lg** (`0 2px 6px -2px rgb(41 33 24 / 0.1), 0 10px 24px -8px rgb(41 33 24 / 0.16)`): menus, popovers, dialogs (`overlay`).
- **elev-xl** (`0 4px 10px -4px rgb(41 33 24 / 0.12), 0 24px 48px -16px rgb(41 33 24 / 0.24)`): the inspector beside the page.

The primary button adds a faint inner highlight (`inset 0 1px 0 rgb(255 255 255 / 0.16)`).

### Named Rules

**The Sheet on Paper Rule.** A card lies flat on the paper (elev-sm). Only what floats above the page (menus, dialogs, the inspector) lies higher, and cards never nest: an empty state inside a card collapses to a plain line.

## Paper

The ground is a real paper surface, not a flat fill. Three utilities in `layout.css` compose it:

- **`paper-texture`**: two background layers fixed to the window, a fine grain on top (an SVG `feTurbulence` tile, 160px, ink at 9% by day, warm white at 6% at night) over our own fibre-and-mottle tile (`static/paper/paper-light.webp` multiplied by day, `paper-dark.webp` screened at night). Because the tiles hang from the window, a sticky row's paper lines up with the panel under it.
- **`paper`**: Paper (#f4f1ea, night #24201b) plus the texture. The page panel and the sticky section-tab row.
- **`paper-deep`**: Deep Paper (#edeae3, night #1f1b16) plus the texture. The shell and the sidebar.

Sheets (cards, tables, popovers) are never textured. The tiles are drawn from noise by `scripts/art/paper.py`; no source image.

## Page art

A terracotta halftone print of a Java landscape lies at the foot of every page (`PageArt.svelte`, mounted once in the shell after the page). One scene per area, chosen by path in `features/shell/art.ts`: **terraces** for a project's pages, **lake** for analytics, **harbour** for billing, plan, usage, ledgers and admin money, **volcano** for servers and admin, and **temple** for the workspace, the account and anything else.

- **Box:** as wide as the panel, `clamp(7.5rem, 21vw, 19rem)` tall, pulled up by 22% of its height into the page's bottom padding, `z-index: -1`, anchored right-bottom with `object-fit: cover`. Its height is set in CSS, so its lazy arrival moves nothing.
- **Night:** the print is lifted toward the night terracotta and set back (`opacity: 0.5; filter: brightness(1.6) saturate(0.85)`).
- **Absent:** on a page that fills the panel (`.page:has(> .fill)`), where there is no room.
- **Decorative only:** `aria-hidden`, `alt=""`, lazy, not draggable or selectable, no pointer events.
- **Files:** `static/art/{scene}-800.webp` and `-1600.webp` (`srcset`), each printed at its own size so the dots stay round.
- **Provenance:** plates from Franz Wilhelm Junghuhn's Java album (lithographs by C. W. Mieling, 1853 to 1854), public domain, Rijksmuseum scans dedicated CC0. Sources, licences and the rebuild commands are in `scripts/art/README.md`; a new scene is added there first.

## Shapes

Gentle, generous curves scaled by role: a 6px radius for small inline targets and links, 8px for controls (buttons, inputs), 12px for cards and icon tiles, 14px for the notice band and what floats, 16px for the page panel, and full rounding for pills, sidebar items, dots, badges, meters, avatars and the step circles. Borders are 1px hairlines. Rows are separated by rules rather than boxes, and an empty placeholder uses a dashed `line-strong` border. Icons are Lucide line icons at 16px (14px in small controls); sidebar icons are 18px with a 1.5 stroke.

## Components

### Buttons

Calm and compact: one filled terracotta button per view, the rest outlined or ghost.

- **Primary** (default): terracotta fill, white 14px/500 text, 8px radius, 32px tall (36px `lg`, 28px `sm`, 24px `xs`), 12px side padding, inner highlight plus elev-xs. Hover goes to kiln terracotta.
- **Outline:** sheet fill, line-strong border, ink text, elev-xs. Hover gives a gray-8 border on a gray-2 fill.
- **Secondary:** gray-3 fill. **Ghost:** no fill, gray-3 on hover.
- **Destructive:** an outlined button with crimson text and a crimson wash on hover. **Destructive solid** is for the final confirm only.
- **Link:** terracotta text, underline on hover.
- **States:** focus shows a 2px terracotta ring offset 2px from the paper. Disabled sits at 50% opacity with no pointer events.

### Cards

A white sheet holding one concern. 12px radius, hairline border, elev-sm. The header is at least 48px tall with a 15px/600 title and an optional action, over a hairline. A data card may carry a **note**: one 13px gray-11 line under the title saying what its numbers cover ("Last 30 days", the month). The body pads 20px, or runs flush for lists. A danger card has a crimson/50 border and a crimson title, and it is always the last card on a page. A card that is itself a link answers hover and focus with a gray-8 border.

### Navigation (sidebar)

- The workspace mark and switcher sit at the top, with a search field below (36px, sheet/70 fill, hairline, kbd hint).
- Grouped items come next, each group under a group label (11px/500, 0.14em tracking, uppercase, gray-11) with 24px between groups. Items are 40px full-radius rows with 12px side padding, 15px text and an 18px icon at a 1.5 stroke in ink; gray-3 on hover.
- **Current item:** a terracotta pill with white text and icon, weight 500; kiln terracotta on hover.
- **NEW badge:** a terracotta pill (10px/600, uppercase, wide tracking) flanked by two small Sparkle marks, and sheet-on-terracotta-text when its item is current. Only on the one thing that is new, and hidden while the item is broken or waiting.
- **Waiting or broken:** a dot only (ochre for approvals waiting, crimson for alerts firing or a broken item) with a sheet ring; the count and word are in screen-reader text. No visible counts.
- **Overflow:** the list scrolls under a 24px fade mask at its foot, with 24px padding under the last group so nothing stays faded at the end.
- **Foot:** the status line (dot plus words) and the account card.

### Data patterns

- **StatRow** (`components/data/StatRow.svelte`): a row of figures in cells split by 1px hairlines (the line colour through a gap). Each cell is a 13px gray-11 label, the figure in Stat serif, and an optional 13px muted line. Two a row on a phone; four (or three, for six figures) from 1024px.
- **Meter** (`Meter.svelte`): an allowance. Name at left, "used / limit" at right (limit in gray-11), a 4px full-radius terracotta bar on gray-4, and one optional 13px muted line. Past the limit the bar turns ochre.
- **ShareBar** (`ShareBar.svelte`): a row's share of a whole in a table: a 6px terracotta bar on gray-4 (64 to 160px wide) and a right-aligned 13px percentage. Over 100%, full and ochre, the percentage saying how far.
- **Plan summary** (`features/platform/PlanSummary.svelte`): a sheet (12px radius, 20px padding) at the top of a data page. A group-label title over the plan name in the serif at 44px, then up to three Meters, then one 13px gray-11 line of facts over a hairline (a state pill when in grace or suspended, paid until, credit, reset day, as of) ending in an ink link with an arrow.
- **Segmented picks** (`.picks.segmented`): a card's period (7d, 30d, 90d). A gray-3 track (10px radius, 3px padding) with 13px picks; the chosen one is a sheet with elev-xs and no underline. At night the track is gray-2 and the chosen pick gray-5. Plain `.picks` stay the underlined line under Inputs.
- **Tables:** `.data` is the table inside a flush Card: a gray-2 header row of 13px/500 gray-11 labels, 14px rows split by hairlines, `.num` cells right-aligned in tabular figures, first and last cells on the card's 20px padding. `Table.Root card` (the `table-card` utility) frames a table that is the page's content as its own sheet: 40px header on gray-2, 56px rows, the same 20px outer padding.

### Section tabs

A sticky row on paper under the page title. Tabs are 44px tall and graphite. The current tab is ink, weight 500, with a 2px terracotta underline lying on the row's hairline.

### State pill and dot

- **Pill:** 24px tall, full radius, 12px/500, a wash fill with a coloured dot and the state word (ok: moss; waiting: ochre; broken: crimson). Never used for a label that is not a state.
- **Dot:** 8px; a hollow dot (1.5px ring) means asleep. Rows hang their dot in the gutter.

### Notice banner (signature)

News worth one look: a terracotta wash band with a terracotta edge, 14px radius and 20px by 24px padding. It holds a 44px terracotta circle with a white icon, a serif 20px title, an outlined action with an arrow, and a dismiss button (32px ghost). It stays dismissed per browser. Its action is outlined so that the page's one filled action stays the page's.

### Empty guide (signature)

A list with nothing on it yet. It is one card: an icon tile (36px, gray-2, hairline, 12px radius) with a 15px/600 title, then up to three steps in columns separated by hairlines, each led by a 28px serif numeral in gray-10, then a mono line to copy in a set-back row. A plain **Empty state** is one card-line (title, optional reason, one action) that becomes a borderless line inside a card.

### Overview greeting and Activity (signature)

The serif greeting, then a 15px graphite numbers line where each figure is ink/500 with a dotted underline, then the actions row with the state line on the right. **Activity** is a card of four cells separated by hairlines (two by two below 1024px). Each cell has a 13px graphite label, a serif stat figure, and an optional 13px comparison line. **First steps** is a card with an ink progress meter (6px, full radius, on gray-4) and numbered circles that turn into moss checks.

### Project Today head (signature)

The project's name as the serif greeting size, then one 15px graphite sentence of how it is ("Running in production. 4 services, last deploy 2 h ago."), then **Open app** (primary) and **Deployments** (outline). Under it an **Overview** card of up to four stat cells: Status (the state word in the serif with its coloured dot: moss Running, red Degraded, graphite Asleep), Services (with "3 running · 1 asleep"), Database (size, "of 1 GiB"), Users or Revenue. **Needs you** and **Changed** are titled cards with a muted count beside the title; their rows run edge to edge inside the card, the name in ink/500, detail muted. Figures without a titled card of their own (Users, Ledger, Billing, Analytics) sit in a StatStrip: the same cells framed like a card.

### Inputs

Bordered in `control` (#8f8b85, at least 3:1), 8px radius, sheet fill, with graphite placeholders, the terracotta focus ring, and a crimson border plus ring when invalid. One of a few options is a line of **picks**: the chosen word is ink, weight 500, underlined 1.5px at 6px offset, and the others are graphite.

## Do's and Don'ts

### Do:

- **Do** use terracotta (#c65129, hover #b54216) only for the filled action, the current place, links (#b34014) and focus (#c9542c).
- **Do** put every state colour beside its word: moss for well, ochre for waiting, crimson for broken.
- **Do** set the greeting (48px), page names (40px) and lone figures (34px) in Geist Serif 400, and everything operated in Outfit.
- **Do** keep ids, keys and commands in Geist Mono with slashed zero.
- **Do** lay sheets (#fffefc, 12px radius, hairline, elev-sm) on textured paper (`paper`, #f4f1ea), and keep the shell and sidebar on `paper-deep` (#edeae3).
- **Do** end every page that scrolls with its area's print, and add a scene only with its source and licence in `scripts/art/README.md`.
- **Do** start names, sections and rows on the one edge, and hang state dots in the gutter.
- **Do** keep one filled button per view; the notice's action is outlined.
- **Do** keep copy in Indonesian and English in step, and short.

### Don't:

- **Don't** use blue, or any hue other than terracotta, for a primary action or the current place.
- **Don't** use terracotta in a chart for anything but count bars and allowance or share bars, or moss and ochre in a chart at all except ochre past a limit.
- **Don't** texture a sheet, or put a print on a page that fills the panel.
- **Don't** use identity hues (sea, violet, magenta) for state or action.
- **Don't** add taglines, helper sentences, secondary labels or eyebrow/kicker lines above headings; if a screen needs them, fix the layout.
- **Don't** nest cards or give a card a heavier shadow than elev-sm; only floating layers lie higher, and nothing gets a hard offset shadow.
- **Don't** use the serif for labels, buttons, tables or body text, or the serif at any weight but 400.
- **Don't** turn dark into neutral grey or blue-black; it is warm paper at night (#24201b).
- **Don't** show a NEW badge on more than the one thing that is new.
- **Don't** bring back the vital line, or anything like it: a state dot and inline "number word" figures in one line at the top of a page ("● Alive 4 services 312 M"). A page starts with its title; figures go in stat cells; a state is a word with its dot.
