<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import XIcon from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';

	/**
	 * What is selected, beside the page (the shell makes room for it, see `.inspector`). The page
	 * keeps the open item in its URL and renders this while there is one. Esc closes it; on a
	 * phone it covers the page and takes the focus.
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

	/** Something above the page has the keys: a dialog, a menu. */
	const LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || event.defaultPrevented) return;
		if (document.querySelector(LAYER)) return;
		event.preventDefault();
		onclose();
	}
</script>

<svelte:window {onkeydown} />

<aside bind:this={panel} class="inspector" aria-label={m.inspector_label()} tabindex="-1">
	<header class="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-2 pl-5">
		<h2 class={['min-w-0 flex-1 truncate text-sm font-semibold', mono && 'font-mono']}>{title}</h2>
		<Button variant="ghost" size="icon-sm" aria-label={m.action_close()} onclick={onclose}>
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
