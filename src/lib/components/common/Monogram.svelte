<script lang="ts">
	import { cn } from '#lib/utils.js';

	/**
	 * A small tile with the first letter of a name, so a list of people, projects or workspaces
	 * has something to scan. Its hue is the thing's own: always the same for the same `seed` (an
	 * id), else for the same name. Identity only, never state. Decorative: the name is next to it.
	 */
	let {
		name,
		seed,
		class: className = 'size-7 text-[13px]'
	}: {
		name: string;
		/** What stays the same when the name changes (an id). */
		seed?: string;
		class?: string;
	} = $props();

	const HUES = [
		'bg-id-sea-subtle text-id-sea-text',
		'bg-id-violet-subtle text-id-violet-text',
		'bg-id-magenta-subtle text-id-magenta-text'
	];
	const letter = $derived((name.trim()[0] ?? '?').toUpperCase());
	const hue = $derived.by(() => {
		let sum = 0;
		for (const char of seed ?? name) sum = (sum * 31 + char.charCodeAt(0)) >>> 0;
		return HUES[sum % HUES.length];
	});
</script>

<span
	aria-hidden="true"
	class={cn(
		'inline-flex shrink-0 items-center justify-center rounded-md font-semibold select-none',
		hue,
		className
	)}
>
	{letter}
</span>
