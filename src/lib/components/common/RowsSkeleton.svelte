<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';

	/** Placeholder rows with the same height as real table rows (40 px), so nothing shifts. */
	let { rows = 5, columns = 3 }: { rows?: number; columns?: number } = $props();
</script>

<div class="overflow-hidden rounded-xl border" aria-busy="true">
	<div class="h-9 border-b bg-gray-2"></div>
	{#each { length: rows }, row (row)}
		<div class="flex h-10 items-center gap-6 border-b px-3 last:border-b-0">
			{#each { length: columns }, column (column)}
				<Skeleton class="h-3.5 {column === 0 ? 'w-40' : 'w-24'}" />
			{/each}
		</div>
	{/each}
</div>
