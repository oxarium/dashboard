# Dashboard — design rule (owner)

I want this to be as perfect as Linear's website or Apple Notes: simple purpose, simple architecture, simple design, simple implementation. Cut taglines, helper text and secondary labels. If a screen needs them to make sense, fix the layout. Every decision should elevate the user experience (UX), developer experience (DX) and agent experience (AX) at once, without breaking anything.

Since 2026-12-15 (owner): simple does not mean colourless or flat.

- **One server, one codebase.** Design the console a person sees on their own Oxarium server: sign in, their workspaces and projects, the workspace home. Parts that only another edition has stay out of sight unless `/v1/meta` reports that edition; never design them into this one.
- **Blue is the primary colour.** It marks what you can press and what is selected. State keeps its own colours (alive, waiting, broken), always with a word. Identity colours belong to content (monograms, icons, charts). One colour, one meaning.
- **Group everything.** Sidebars have titled groups with icons. An area with many sections gets a section list, each section its own page. Inside a page, one card per concern. A page that needs more than one screen of inputs is split. Destructive actions sit in one last group.
- A group title replaces a helper sentence; it never brings one back.

Visual north star: `contract/docs/design/DIRECTION.md` (v3) and the references beside it. Use them as the direction, never as a template to copy. Review screens with the `apple-design` skill and cite the guideline a change rests on.
