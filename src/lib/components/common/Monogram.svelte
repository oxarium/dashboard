<script lang="ts">
	import { cn } from '#lib/utils.js';

	/**
	 * A small coloured tile with the first letter of a name. The colour comes from `seed` (an id),
	 * so a project looks the same everywhere. Decorative: the name is always next to it.
	 */
	let {
		name,
		seed,
		class: className = 'size-7 text-[13px]'
	}: { name: string; seed: string; class?: string } = $props();

	const hue = $derived.by(() => {
		let hash = 0;
		for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
		return hash % 360;
	});
	const letter = $derived((name.trim()[0] ?? '?').toUpperCase());
</script>

<span
	aria-hidden="true"
	class={cn(
		'inline-flex shrink-0 items-center justify-center rounded-lg sheen font-semibold text-white shadow-[var(--elev-xs),var(--edge-accent)] select-none',
		className
	)}
	style:background-color="oklch(0.5 0.105 {hue})"
>
	{letter}
</span>
