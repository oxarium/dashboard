<script lang="ts">
	import { patient } from '#lib/patient.js';
	import type { Component, Snippet } from 'svelte';

	type MenuComponent = Component<{ open?: boolean; card?: boolean }, object, 'open'>;

	/**
	 * Header menus are visible on every page but opened rarely. Until first use this renders a
	 * plain trigger button with identical look; the real menu (bits-ui + positioning) loads on
	 * intent (hover/focus) and replaces it when activated, opening immediately.
	 */
	let {
		load,
		label,
		class: className,
		card = false,
		children
	}: {
		load: () => Promise<{ default: MenuComponent }>;
		label: string;
		class: string;
		/** Passed to the menu: its wide (sidebar card) trigger. */
		card?: boolean;
		children: Snippet;
	} = $props();

	let active = $state(false);
	let open = $state(false);
	// Without a connection the menu's code cannot load: the trigger stays, and says why.
	const loading = patient(() => load(), true);
	const warm = () => void load().catch(() => {});

	function activate() {
		active = true;
		open = true;
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
			event.preventDefault();
			activate();
		}
	}
</script>

{#snippet placeholder(expanded: boolean)}
	<button
		type="button"
		class={className}
		aria-label={label}
		aria-haspopup="menu"
		aria-expanded={expanded}
		onpointerenter={warm}
		onfocus={warm}
		onclick={activate}
		{onkeydown}
	>
		{@render children()}
	</button>
{/snippet}

{#if active}
	{#await loading()}
		{@render placeholder(true)}
	{:then { default: Menu }}
		<Menu bind:open {card} />
	{/await}
{:else}
	{@render placeholder(false)}
{/if}
