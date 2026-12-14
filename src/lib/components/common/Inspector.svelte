<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import XIcon from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';

	/**
	 * What is selected, beside the page (the shell makes room for it, see `.inspector`). The page
	 * keeps the open item in its URL and renders this while there is one. Esc closes it and the
	 * focus goes back to its row; on a phone it covers the page and takes the focus.
	 */
	let {
		title,
		mono = false,
		onclose,
		children,
		footer
	}: {
		title: string;
		/** The title is something you copy (a table, an id). */
		mono?: boolean;
		onclose: () => void;
		children: Snippet;
		/** Actions that stay in view under the content. */
		footer?: Snippet;
	} = $props();

	let panel = $state<HTMLElement | null>(null);
	$effect(() => {
		if (panel && !window.matchMedia('(width >= 64rem)').matches) panel.focus();
	});

	/** What had the focus when this opened: the row, when the keyboard opened it. */
	let cameFrom: HTMLElement | null = null;
	$effect(() => {
		const at = document.activeElement;
		cameFrom = at instanceof HTMLElement && at !== document.body ? at : null;
	});
	/** The row this belongs to: the one the page marks as open, else where the focus came from. */
	const row = () =>
		document.querySelector<HTMLElement>('main [data-row][aria-current]') ??
		(cameFrom?.isConnected ? cameFrom : null);
	const first = () =>
		panel?.querySelector<HTMLElement>('button, a[href], input, select, textarea, [tabindex="0"]');

	function close() {
		// Focus inside the panel would vanish with it: hand it back to the row first.
		if (panel?.contains(document.activeElement)) row()?.focus();
		onclose();
	}

	/** Something above the page has the keys: a dialog, a menu. */
	const LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
	function onkeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || document.querySelector(LAYER)) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			close();
			return;
		}
		// The panel sits beside its row on screen but far from it in the page's order (after
		// every other row). Tab on the open row steps into the panel, and Shift+Tab at the
		// panel's start steps back.
		if (event.key !== 'Tab') return;
		const at = document.activeElement;
		const from = row();
		const into = first();
		if (!from || !into) return;
		if (!event.shiftKey && at === from) {
			event.preventDefault();
			into.focus();
		} else if (event.shiftKey && (at === into || at === panel)) {
			event.preventDefault();
			from.focus();
		}
	}
</script>

<svelte:window {onkeydown} />

<aside bind:this={panel} class="inspector" aria-label={m.inspector_label()} tabindex="-1">
	<header class="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-2 pl-5">
		<h2 class={['min-w-0 flex-1 truncate text-sm font-semibold', mono && 'font-mono']}>{title}</h2>
		<Button variant="ghost" size="icon-sm" aria-label={m.action_close()} onclick={close}>
			<XIcon aria-hidden="true" />
		</Button>
	</header>
	<div class="min-h-0 flex-1 overflow-y-auto px-5 py-4">{@render children()}</div>
	{#if footer}
		<footer class="flex shrink-0 items-center gap-2 border-t border-line px-5 py-3">
			{@render footer()}
		</footer>
	{/if}
</aside>
