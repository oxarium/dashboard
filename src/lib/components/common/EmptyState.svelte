<script lang="ts">
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import type { NavIconName } from '#lib/features/shell/nav-icons.js';
	import type { Snippet } from 'svelte';

	/**
	 * Nothing here yet: one line that says what is missing, and the one thing to do about it,
	 * in a calm card of its own (a plain line inside a card). `note` is only for a reason the
	 * action is not there (a role, a setting someone else owns). A list page whose first item
	 * takes a few steps uses EmptyGuide instead.
	 */
	let {
		title,
		note,
		icon,
		action
	}: { title: string; note?: string; icon?: NavIconName; action?: Snippet } = $props();
</script>

<div class="empty flex flex-wrap items-center gap-x-4 gap-y-3 text-sm">
	{#if icon}
		<span
			class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-gray-2 text-gray-11"
			aria-hidden="true"
		>
			<NavIcon name={icon} class="size-4" />
		</span>
	{/if}
	<!-- The lines keep a reading width; the column fills the row, so the action stands at its end. -->
	<div class="grid min-w-0 flex-1 basis-48 gap-0.5">
		<p class="max-w-prose font-medium">{title}</p>
		{#if note}<p class="max-w-prose text-gray-11">{note}</p>{/if}
	</div>
	{@render action?.()}
</div>
