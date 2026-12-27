<script lang="ts" module>
	export type Stat = {
		label: string;
		value: string;
		sub?: string;
		testid?: string;
		/** A state's colour (`text-moss`, `text-red`…): a dot beside the word, which says it too. */
		dot?: string;
	};
</script>

<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';

	/**
	 * A row of figures, each in its own cell split by hairlines: a small label, the figure in the
	 * display serif, and an optional muted line under it ("1 failed", "+12% vs the period before").
	 * Two cells a row on a phone; from a wide screen one row of up to four (six make two of three).
	 * A last cell alone on a phone's row takes the whole row, so no empty cell shows.
	 */
	let {
		stats,
		testid,
		loading = 0
	}: {
		stats: Stat[];
		testid?: string;
		/** Before the figures: this many cells of the same shape, so nothing moves when they come. */
		loading?: number;
	} = $props();
	// A number keeps its unit ("31 s", "46 MiB" never split), so a long figure breaks only between
	// parts; a unit that is a word ("7,362 credits") goes to the next line where a cell is narrow.
	const glued = (value: string) => value.replace(/(\d) (?=\p{L}{1,4}(?!\p{L}))/gu, '$1\u00a0');
	const count = $derived(loading > 0 ? loading : stats.length);
	const WIDE = [
		'lg:grid-cols-1',
		'lg:grid-cols-1',
		'lg:grid-cols-2',
		'lg:grid-cols-3',
		'lg:grid-cols-4'
	];
	const wide = $derived(
		count % 4 === 0
			? 'lg:grid-cols-4'
			: count % 3 === 0
				? 'lg:grid-cols-3'
				: (WIDE[count] ?? 'lg:grid-cols-4')
	);
	const CELL = 'grid min-w-0 content-start gap-1 bg-sheet px-5 py-4';
</script>

<!-- The hairlines are the line colour showing through a 1 px gap between cells. -->
<dl
	class={[
		'grid gap-px bg-line max-lg:[&>:last-child:nth-child(odd)]:col-span-2',
		count === 1 ? 'grid-cols-1' : 'grid-cols-2',
		wide
	]}
	data-testid={testid}
>
	{#if loading > 0}
		{#each { length: loading }, i (i)}
			<div class={CELL} aria-hidden="true">
				<dt><Skeleton class="my-px h-4 w-16" /></dt>
				<dd class="font-display text-[1.75rem] leading-tight sm:text-stat">
					<Skeleton class="inline-block h-[0.8em] w-24 align-middle" />
				</dd>
				<dd><Skeleton class="my-px h-4 w-20" /></dd>
			</div>
		{/each}
	{:else}
		{#each stats as stat (stat.label)}
			<div class={CELL} data-testid={stat.testid}>
				<dt class="text-[13px] text-gray-11">{stat.label}</dt>
				<!-- A state's dot hangs in the cell's left padding, so every figure starts on one edge. -->
				<dd class="relative font-display text-[1.75rem] leading-tight tabular-nums sm:text-stat">
					{#if stat.dot}<span
							class={['absolute top-1/2 -left-3.5 dot -translate-y-1/2', stat.dot]}
							aria-hidden="true"
						></span>{/if}{glued(stat.value)}
				</dd>
				{#if stat.sub}
					<dd class="text-[13px] text-gray-11">{stat.sub}</dd>
				{/if}
			</div>
		{/each}
	{/if}
</dl>
