<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { theme } from '#lib/theme.svelte.js';
	import { FitAddon } from '@xterm/addon-fit';
	import { Terminal, type ITheme } from '@xterm/xterm';
	import '@xterm/xterm/css/xterm.css';
	import { untrack } from 'svelte';
	import { openTerminal, type TerminalEnd, type TerminalPlace } from './terminal';
	import { withConstructedRules } from './terminal-rules';

	/**
	 * One shell, from its first letter to its last: it opens when it comes onto the page and closes
	 * when it leaves. The page around it says how it stands, and draws a new one for the next.
	 */
	let {
		name,
		place,
		onstarted,
		onended,
		onrefused
	}: {
		/** Whose shell it is, for a screen reader. */
		name: string;
		place: TerminalPlace;
		onstarted: () => void;
		onended: (end: TerminalEnd) => void;
		/** The server said no: there is nothing on the screen, and nothing will come. */
		onrefused: (error: unknown) => void;
	} = $props();

	const FONT = '"Geist Mono", ui-monospace, Menlo, Consolas, monospace';
	const FONT_PX = 13;
	// A letter is measured once, when the terminal opens: in its own face, not in the fallback.
	const face = document.fonts.load(`${FONT_PX}px "Geist Mono"`).catch(() => undefined);
	const id = $props.id();
	let terminal = $state.raw<Terminal>();

	/** The console's own colours: the terminal is a part of the page, in both themes. */
	function colours(): ITheme {
		const style = getComputedStyle(document.documentElement);
		const of = (name: string) => style.getPropertyValue(name).trim();
		const dark = theme.resolved === 'dark';
		const [red, green, yellow, blue, magenta, cyan] = [
			of('--red-text'),
			of('--moss-text'),
			of('--amber-text'),
			of('--id-violet-text'),
			of('--id-magenta-text'),
			of('--id-sea-text')
		];
		return {
			background: of('--sheet'),
			foreground: of('--ink'),
			cursor: of('--brand'),
			cursorAccent: of('--sheet'),
			selectionBackground: of('--gray-6'),
			black: of(dark ? '--paper-deep' : '--ink'),
			white: of(dark ? '--ink' : '--gray-6'),
			brightBlack: of('--gray-10'),
			brightWhite: of(dark ? '--ink' : '--sheet'),
			...{ red, green, yellow, blue, magenta, cyan },
			brightRed: red,
			brightGreen: green,
			brightYellow: yellow,
			brightBlue: blue,
			brightMagenta: magenta,
			brightCyan: cyan
		};
	}
	$effect(() => {
		void theme.resolved;
		const on = terminal;
		// After the frame in which the page itself has changed its colours.
		const frame = requestAnimationFrame(() => {
			if (on) on.options.theme = colours();
		});
		return () => cancelAnimationFrame(frame);
	});

	/**
	 * Every key belongs to the shell, but for three things a page has to keep: Escape and then Tab
	 * leaves the terminal, as it leaves an editor; Ctrl+C copies while something is selected; and
	 * Ctrl+V pastes.
	 */
	function keys(on: Terminal): (event: KeyboardEvent) => boolean {
		let escaped = -Infinity;
		return (event) => {
			if (event.type !== 'keydown' || event.key === 'Shift') return true;
			if (event.key === 'Tab' && event.timeStamp - escaped < 2000) return false;
			escaped = event.key === 'Escape' ? event.timeStamp : -Infinity;
			if (!event.ctrlKey || event.altKey || event.metaKey) return true;
			const key = event.key.toLowerCase();
			if (key === 'c' && on.hasSelection()) {
				setTimeout(() => on.clearSelection());
				return false;
			}
			return key !== 'v';
		};
	}

	function screen(host: HTMLElement) {
		return untrack(() => {
			const on = new Terminal({
				theme: colours(),
				fontFamily: FONT,
				fontSize: FONT_PX,
				fontWeightBold: 600,
				lineHeight: 1.25,
				cursorBlink: true,
				minimumContrastRatio: 4.5,
				screenReaderMode: true,
				scrollback: 5000
			});
			const fit = new FitAddon();
			on.loadAddon(fit);
			const clear = withConstructedRules(() => on.open(host));
			on.textarea?.setAttribute('aria-label', m.compute_terminal_label({ name }));
			on.textarea?.setAttribute('aria-describedby', id);
			on.attachCustomKeyEventHandler(keys(on));
			fit.fit();
			const session = openTerminal(
				place,
				{ cols: on.cols, rows: on.rows },
				{
					started() {
						on.focus();
						onstarted();
					},
					output: (bytes, shown) => on.write(bytes, shown),
					ended(how) {
						on.options.disableStdin = true;
						on.options.cursorBlink = false;
						onended(how);
					},
					refused: onrefused
				}
			);
			on.onData(session.type);
			on.onBinary(session.report);
			on.onResize(({ cols, rows }) => session.resize(cols, rows));
			const sizes = new ResizeObserver(() => fit.fit());
			sizes.observe(host);
			terminal = on;
			return () => {
				sizes.disconnect();
				session.close();
				on.dispose();
				clear();
			};
		});
	}
</script>

<p {id} class="sr-only">{m.compute_terminal_leave()}</p>
<div class="min-h-48 flex-1 overflow-hidden py-3 pr-1 pl-(--edge)" data-testid="terminal">
	{#await face then}
		<div class="h-full" {@attach screen}></div>
	{/await}
</div>
