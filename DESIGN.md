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
    fontFamily: "'Source Serif 4', 'Source Serif Fallback', ui-serif, Georgia, serif"
    fontSize: '48px'
    fontWeight: 400
    lineHeight: '54px'
    letterSpacing: '-0.025em'
  page-title:
    fontFamily: "'Source Serif 4', 'Source Serif Fallback', ui-serif, Georgia, serif"
    fontSize: '2.5rem'
    fontWeight: 400
    lineHeight: '3rem'
    letterSpacing: '-0.02em'
  stat:
    fontFamily: "'Source Serif 4', 'Source Serif Fallback', ui-serif, Georgia, serif"
    fontSize: '34px'
    fontWeight: 400
    lineHeight: '40px'
    letterSpacing: '-0.02em'
  notice-title:
    fontFamily: "'Source Serif 4', 'Source Serif Fallback', ui-serif, Georgia, serif"
    fontSize: '20px'
    fontWeight: 400
    lineHeight: '28px'
    letterSpacing: '-0.01em'
  lead:
    fontFamily: "'Plus Jakarta Sans', 'Jakarta Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '15px'
    fontWeight: 400
    lineHeight: '24px'
  card-title:
    fontFamily: "'Plus Jakarta Sans', 'Jakarta Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '15px'
    fontWeight: 600
    lineHeight: '20px'
  body:
    fontFamily: "'Plus Jakarta Sans', 'Jakarta Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '14px'
    fontWeight: 400
    lineHeight: '20px'
    fontFeature: "'tnum'"
  secondary:
    fontFamily: "'Plus Jakarta Sans', 'Jakarta Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '13px'
    fontWeight: 400
    lineHeight: '20px'
  label:
    fontFamily: "'Plus Jakarta Sans', 'Jakarta Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '12px'
    fontWeight: 500
    lineHeight: '16px'
  nav-group:
    fontFamily: "'Plus Jakarta Sans', 'Jakarta Fallback', ui-sans-serif, system-ui, sans-serif"
    fontSize: '11px'
    fontWeight: 600
    lineHeight: '16px'
    letterSpacing: '0.08em'
  mono:
    fontFamily: "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace"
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
    rounded: '{rounded.lg}'
    padding: '0 10px'
    height: '36px'
  nav-item-current:
    backgroundColor: '{colors.terracotta}'
    textColor: '#ffffff'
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

<!-- Provenance: recorded after the build (dashboard at git a845dd2, finish verdict: ship) from the shipped code. The direction was pinned whole by the owner's words (order 34); no concept seed. PRODUCT.md was written from the owner's documents and still awaits the owner's confirmation. Light values are in the frontmatter; the dark theme ("the same paper at night") is in .impeccable/design.json. -->

## Overview

**Creative North Star: "The Ledger on Good Paper"**

The console greets you the way a well-kept ledger does: the day's state in one serif line, then the work. The ground is warm paper with a faint grain. The things you work with sit on it as white sheets with soft edges and a low, close shadow. Only what can be pressed and where you are carries the terracotta brand colour. Everything else is ink, graphite and hairline, so the one coloured thing on a screen is the thing to do.

The serif is kept for the few moments that stand alone: the greeting, a page's name, a figure that is read by itself. Everything you operate is set in a calm humanist sans, and anything you copy or type (an id, a key, a command) is in mono. State is never only a colour: moss, ochre and crimson always sit beside a word. Copy is short and in plain Indonesian or English. A layout that needs a tagline or helper sentence to make sense gets fixed instead.

Dark is the same paper at night (warm brown-black, never neutral grey or blue-black), with the terracotta lifted so it still reads. Light is the default, and dark follows the system setting. The system rejects the category default: a grey admin grid with a blue accent and a wall of metric tiles.

**Key Characteristics:**

- Warm paper ground with grain; white sheets on it; a deeper paper under the sidebar; the page as an inset panel.
- One brand hue (terracotta) for pressable and selected, and nothing else.
- Source Serif 4 for the greeting, page names and lone figures; Plus Jakarta Sans for the UI; JetBrains Mono for ids and code.
- State as a dot or pill, always with its word.
- Tabular figures everywhere; numbers line up.

## Colors

A warm, low-chroma paper-and-ink palette with one terracotta brand colour and three earthy state hues. Every value is generated by `scripts/theme.mjs` and checked by `scripts/contrast.mjs` (text at least 4.5:1; control borders, focus rings and dots at least 3:1).

### Primary

- **Terracotta** (#c65129, the same in both themes): the filled button, the current sidebar item, the NEW badge and the notice's mark. Hover deepens to **Kiln Terracotta** (#b54216).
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

- **Paper** (#f4f1ea): the page panel, always with the grain tile.
- **Deep Paper** (#edeae3): the shell behind the panel and the sidebar.
- **Sheet** (#fffefc): cards, popovers, the inspector.
- **Ink** (#211d18): text and the first chart series. **Graphite** (#655e54): secondary text, placeholders, inactive tabs.
- **Hairline** (#e4ded3): card borders and row rules. **Line Strong** (#d1cec7): outlined controls and overlays. **Control** (#8f8b85): input borders.
- A twelve-step warm gray ramp (`--gray-1` to `--gray-12`) supplies wells (gray-2), quiet fills and hovers (gray-3) and pointer-hover borders (gray-8).

### Named Rules

**The One Hue to Press Rule.** Terracotta means "you can press this" or "you are here". It never marks state, identity, a chart series or decoration. Audit test: cover every terracotta pixel and the screen should lose only its actions and its current place.

**The Word Beside the Colour Rule.** Moss, ochre and crimson only appear next to the word they mean ("3 waiting", "Alerts firing: 1"). A dot alone is never the message.

**The Ink Chart Rule.** Charts and meters are drawn in ink and gray (the First steps meter is an ink bar on gray-4; the first chart series is ink). The identity hues may separate further series. Terracotta and the state hues stay out of charts.

## Typography

**Display Font:** Source Serif 4 400, self-hosted and latin-subset, with the metric-matched 'Source Serif Fallback' (Times New Roman, size-adjust 112.4%) so the swap does not move the greeting. It is set only at weight 400, with tight negative tracking.
**UI Font:** Plus Jakarta Sans 400 to 600, self-hosted, with the metric-matched 'Jakarta Fallback' (Arial, size-adjust 105%). Word spacing is opened to 0.09em on body text because the face's space is narrow.
**Mono Font:** JetBrains Mono 400 to 600 with slashed zero (`'zero'`), used only for what is copied or typed: ids, slugs, keys, commands.

The whole body uses tabular figures (`font-variant-numeric: tabular-nums`).

### Hierarchy

- **Greeting** (Serif 400, 48px/54px, -0.025em; 34px/40px below 640px): the overview's one line of the day. Once per console.
- **Page title** (Serif 400, 40px/48px, -0.02em; 32px/40px below 640px; 24px/32px on a page that fills the screen): the page's or area's name.
- **Stat** (Serif 400, 34px/40px, -0.02em, tabular): a figure read by itself (Activity cells, billing totals, the current plan). Step numerals and plan facts use the same serif at 28px/36px in gray-10 or ink.
- **Notice title** (Serif 400, 20px/28px, -0.01em): the headline of a news band.
- **Lead** (Sans 400, 15px/24px, graphite): the overview's numbers line, under a title. At most one sentence.
- **Card title** (Sans 600, 15px): the heading of a card or section.
- **Body** (Sans 400, 14px/20px): everything read. Weight 500 marks what a row is about; 600 marks where you are.
- **Secondary** (Sans 400, 13px/20px, graphite): meta, periods, comparisons ("Up 66% vs last week").
- **Label** (Sans 500, 12px/16px): pills and small counts.
- **Nav group** (Sans 600, 11px/16px, 0.08em tracking, uppercase, graphite): sidebar group titles only.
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
- **No layout shift:** metric-matched fallbacks, reserved min-heights on the numbers line and status row, and skeletons the size of what they replace.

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

## Shapes

Gentle, generous curves scaled by role: a 6px radius for small inline targets and links, 8px for controls (buttons, inputs), 12px for cards, sidebar items and icon tiles, 14px for the notice band and what floats, 16px for the page panel, and full rounding for pills, dots, badges, avatars and the step circles. Borders are 1px hairlines. Rows are separated by rules rather than boxes, and an empty placeholder uses a dashed `line-strong` border. Icons are Lucide line icons at 16px (14px in small controls).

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

A white sheet holding one concern. 12px radius, hairline border, elev-sm. The header is at least 48px tall with a 15px/600 title and an optional action, over a hairline. The body pads 20px, or runs flush for lists. A danger card has a crimson/50 border and a crimson title, and it is always the last card on a page. A card that is itself a link answers hover and focus with a gray-8 border.

### Navigation (sidebar)

- The workspace mark and switcher sit at the top, with a search field below (36px, sheet/70 fill, hairline, kbd hint).
- Grouped items come next, each group under a nav-group label with 20px between groups. Items are 36px, 12px radius, with a 16px icon and gray-3 on hover.
- **Current item:** a terracotta pill with white text and weight 500.
- **NEW badge:** a terracotta pill (11px/600, uppercase) that turns sheet-on-terracotta-text when its item is current. Only on the one thing that is new.
- **Counts:** ochre or crimson dot plus the number.
- **Foot:** the status line (dot plus words) and the account card.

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

### Inputs

Bordered in `control` (#8f8b85, at least 3:1), 8px radius, sheet fill, with graphite placeholders, the terracotta focus ring, and a crimson border plus ring when invalid. One of a few options is a line of **picks**: the chosen word is ink, weight 500, underlined 1.5px at 6px offset, and the others are graphite.

## Do's and Don'ts

### Do:

- **Do** use terracotta (#c65129, hover #b54216) only for the filled action, the current place, links (#b34014) and focus (#c9542c).
- **Do** put every state colour beside its word: moss for well, ochre for waiting, crimson for broken.
- **Do** set the greeting (48px), page names (40px) and lone figures (34px) in Source Serif 4 400, and everything operated in Plus Jakarta Sans.
- **Do** keep ids, keys and commands in JetBrains Mono with slashed zero.
- **Do** lay sheets (#fffefc, 12px radius, hairline, elev-sm) on grained paper (#f4f1ea), and keep the sidebar on deep paper (#edeae3).
- **Do** start names, sections and rows on the one edge, and hang state dots in the gutter.
- **Do** keep one filled button per view; the notice's action is outlined.
- **Do** keep copy in Indonesian and English in step, and short.

### Don't:

- **Don't** use blue, or any hue other than terracotta, for a primary action or the current place.
- **Don't** use terracotta, moss, ochre or crimson in charts or meters; draw them in ink and gray.
- **Don't** use identity hues (sea, violet, magenta) for state or action.
- **Don't** add taglines, helper sentences, secondary labels or eyebrow/kicker lines above headings; if a screen needs them, fix the layout.
- **Don't** nest cards or give a card a heavier shadow than elev-sm; only floating layers lie higher, and nothing gets a hard offset shadow.
- **Don't** use the serif for labels, buttons, tables or body text, or the serif at any weight but 400.
- **Don't** turn dark into neutral grey or blue-black; it is warm paper at night (#24201b).
- **Don't** show a NEW badge on more than the one thing that is new.
