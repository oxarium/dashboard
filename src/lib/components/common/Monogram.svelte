<script lang="ts">
	import { cn } from '#lib/utils.js';

	/**
	 * A small tile with the first letter of a name, so a list of people or projects has something
	 * to scan. It has no colour of its own: colour is for state. Decorative: the name is always
	 * next to it.
	 */
	let {
		name,
		class: className = 'size-7 text-[13px]'
	}: {
		name: string;
		/** No longer used: the tile is the same for everyone. */
		seed?: string;
		class?: string;
	} = $props();

	const letter = $derived((name.trim()[0] ?? '?').toUpperCase());
</script>

<span
	aria-hidden="true"
	class={cn(
		'inline-flex shrink-0 items-center justify-center rounded-md bg-gray-4 font-medium text-gray-11 select-none',
		className
	)}
>
	{letter}
</span>
