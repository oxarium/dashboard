<script lang="ts">
	import { NAV_ICONS, type NavIconName } from '#lib/features/shell/nav-icons.js';

	/** A navigation icon, drawn like a lucide icon (24 px grid, 2 px stroke). Decorative. */
	let { name, class: className = '' }: { name: NavIconName; class?: string } = $props();
</script>

<svg
	viewBox="0 0 24 24"
	width="24"
	height="24"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
	class={className}
	aria-hidden="true"
>
	{#each NAV_ICONS[name] as [tag, attributes], i (i)}
		<svelte:element this={tag} {...attributes} />
	{/each}
</svg>
