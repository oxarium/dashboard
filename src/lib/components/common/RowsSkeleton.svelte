<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';

	/** Placeholder rows with the same height as real rows (44 px), so nothing shifts. */
	let { rows = 5, columns = 3 }: { rows?: number; columns?: number } = $props();
</script>

<div class="rows" aria-busy="true">
	{#each { length: rows }, row (row)}
		<div class="row gap-6">
			{#each { length: columns }, column (column)}
				<Skeleton class="h-3.5 {column === 0 ? 'w-40' : 'w-24'}" />
			{/each}
		</div>
	{/each}
</div>
