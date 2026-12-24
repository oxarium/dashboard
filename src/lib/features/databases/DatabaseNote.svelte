<script lang="ts">
	import MoonIcon from '@lucide/svelte/icons/moon';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * A database's calm line above its page: a change under way, with its bar, or asleep. On a
	 * sheet of its own on every page that draws it, never on the paper.
	 */
	let { progress }: { progress?: string | null } = $props();
</script>

{#if progress}
	<div
		class="grid gap-2 rounded-lg border border-line bg-sheet px-5 py-3 shadow-(--elev-sm)"
		role="status"
		data-testid="db-progress"
	>
		<p class="text-sm">{progress}</p>
		<div
			class="h-1 overflow-hidden rounded-full bg-gray-4"
			role="progressbar"
			aria-label={m.db_progress_label()}
		>
			<div
				class="h-full w-1/3 animate-pulse rounded-full bg-accent-9 motion-reduce:animate-none"
			></div>
		</div>
	</div>
{:else}
	<p
		class="flex items-center gap-2 rounded-lg border border-line bg-sheet px-5 py-3 text-sm text-gray-11 shadow-(--elev-sm)"
		role="status"
	>
		<MoonIcon class="size-4 shrink-0" aria-hidden="true" />
		{m.db_sleeping_note()}
	</p>
{/if}
