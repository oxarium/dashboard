<script lang="ts">
	import StatRow, { type Stat } from '#lib/components/data/StatRow.svelte';
	import { cn } from '#lib/utils.js';

	/**
	 * A page's few headline figures on their own, framed like a card: each in its cell, a small
	 * label over the figure in the display serif (StatRow). For figures that belong to a titled
	 * card, put a StatRow in that card instead.
	 */
	let { stats, class: className }: { stats: Stat[]; class?: string } = $props();
</script>

<div
	class={cn('overflow-hidden rounded-lg border border-line bg-sheet shadow-(--elev-sm)', className)}
>
	<StatRow {stats} />
</div>
