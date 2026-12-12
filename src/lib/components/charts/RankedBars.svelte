<script lang="ts">
	import { cn } from '#lib/utils.js';

	/**
	 * Parts compared with each other: one row per part, largest first, one hue. Every row prints
	 * its name and its number, so nothing depends on the bar or on hovering.
	 */
	let {
		rows,
		format,
		detail,
		mono = false
	}: {
		/** Already sorted, largest first. */
		rows: { name: string; value: number }[];
		format: (value: number) => string;
		/** More about a row on hover and focus (its share of the whole, say). */
		detail?: (row: { name: string; value: number }) => string;
		/** Names are paths or identifiers. */
		mono?: boolean;
	} = $props();

	const max = $derived(Math.max(1, ...rows.map((row) => row.value)));
</script>

<ul class="grid gap-2.5">
	{#each rows as row (row.name)}
		<li class="grid gap-1" data-tooltip={detail?.(row)}>
			<div class="flex items-baseline gap-3 text-[13px]">
				<span class={cn('min-w-0 flex-1 truncate', mono && 'font-mono text-[12.5px]')}>
					{row.name}
				</span>
				<span class="font-medium tabular-nums">{format(row.value)}</span>
			</div>
			<!-- Square at the baseline (left), rounded at the data end. -->
			<div class="h-1.5" aria-hidden="true">
				<div
					class="h-full min-w-0.5 rounded-r-[3px] bg-[var(--chart-1)]"
					style:width="{(row.value / max) * 100}%"
				></div>
			</div>
		</li>
	{/each}
</ul>
