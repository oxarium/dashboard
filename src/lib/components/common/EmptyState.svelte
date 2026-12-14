<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * Nothing here yet: one line that says what is missing, and the one thing to do about it.
	 * `note` is only for a reason the action is not there (a role, a setting someone else owns).
	 */
	let { title, note, action }: { title: string; note?: string; action?: Snippet } = $props();
</script>

<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
	<div class="grid max-w-sm gap-1 text-sm">
		<p>{title}</p>
		{#if note}<p class="text-gray-11">{note}</p>{/if}
	</div>
	{@render action?.()}
</div>
