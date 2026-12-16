<script lang="ts">
	import { NAV_ICONS, type NavIconName } from '#lib/features/shell/nav-icons.js';

	/**
	 * A navigation icon, drawn like a lucide icon (24 px grid). Decorative. The sidebar draws its
	 * icons with a thinner stroke (1.5), all at one size.
	 */
	let {
		name,
		stroke = 2,
		class: className = ''
	}: { name: NavIconName; stroke?: number; class?: string } = $props();
</script>

<svg
	viewBox="0 0 24 24"
	width="24"
	height="24"
	fill="none"
	stroke="currentColor"
	stroke-width={stroke}
	stroke-linecap="round"
	stroke-linejoin="round"
	class={className}
	aria-hidden="true"
>
	{#each NAV_ICONS[name] as [tag, attributes], i (i)}
		<svelte:element this={tag} {...attributes} />
	{/each}
</svg>
