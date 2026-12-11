<script lang="ts">
	import type { Component, Snippet } from 'svelte';

	type MenuComponent = Component<{ open?: boolean }, object, 'open'>;

	/**
	 * Header menus are visible on every page but opened rarely. Until first use this renders a
	 * plain trigger button with identical look; the real menu (bits-ui + positioning) loads on
	 * intent (hover/focus) and replaces it when activated, opening immediately.
	 */
	let {
		load,
		label,
		class: className,
		children
	}: {
		load: () => Promise<{ default: MenuComponent }>;
		label: string;
		class: string;
		children: Snippet;
	} = $props();

	let active = $state(false);
	let open = $state(false);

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
		onpointerenter={() => void load()}
		onfocus={() => void load()}
		onclick={activate}
		{onkeydown}
	>
		{@render children()}
	</button>
{/snippet}

{#if active}
	{#await load()}
		{@render placeholder(true)}
	{:then { default: Menu }}
		<Menu bind:open />
	{/await}
{:else}
	{@render placeholder(false)}
{/if}
