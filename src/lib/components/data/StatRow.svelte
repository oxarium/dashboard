<script lang="ts" module>
	export type Stat = { label: string; value: string; sub?: string; testid?: string };
</script>

<script lang="ts">
	/**
	 * A row of figures, each in its own cell split by hairlines: a small label, the figure in the
	 * display serif, and an optional muted line under it ("1 failed", "+12% vs the period before").
	 * Two cells a row on a phone; four (or three, for six figures) from a wide screen.
	 */
	let { stats, testid }: { stats: Stat[]; testid?: string } = $props();
	// A number keeps its unit ("31 s" never splits), so a long figure breaks only between parts.
	const glued = (value: string) => value.replace(/(\d) (?=\p{L})/gu, '$1\u00a0');
	const wide = $derived(stats.length % 4 === 0 ? 'lg:grid-cols-4' : 'lg:grid-cols-3');
</script>

<!-- The hairlines are the line colour showing through a 1 px gap between cells. -->
<dl class={['grid grid-cols-2 gap-px bg-line', wide]} data-testid={testid}>
	{#each stats as stat (stat.label)}
		<div class="grid min-w-0 content-start gap-1 bg-sheet px-5 py-4" data-testid={stat.testid}>
			<dt class="text-[13px] text-gray-11">{stat.label}</dt>
			<dd class="font-display text-[1.75rem] leading-tight tabular-nums sm:text-stat">
				{glued(stat.value)}
			</dd>
			{#if stat.sub}
				<dd class="text-[13px] text-gray-11">{stat.sub}</dd>
			{/if}
		</div>
	{/each}
</dl>
