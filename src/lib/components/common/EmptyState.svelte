<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * Nothing here yet: one line that says what is missing, and the one thing to do about it.
	 * `note` is only for a reason the action is not there (a role, a setting someone else owns).
	 */
	let { title, note, action }: { title: string; note?: string; action?: Snippet } = $props();
</script>

<div class="flex flex-wrap items-center gap-x-5 gap-y-3 py-3 text-sm">
	<div class="grid max-w-prose gap-1">
		<p>{title}</p>
		{#if note}<p class="text-gray-11">{note}</p>{/if}
	</div>
	{@render action?.()}
</div>
