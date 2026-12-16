<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import type { Row } from './api';
	import { formatMetric } from './format';
	import { emptyValue, metricLabel } from './labels';

	/**
	 * The top rows of one dimension, largest first: name, number and a bar. Pressing a row
	 * narrows everything to it (a filter), so every list is also a way in.
	 */
	let {
		title,
		rows,
		dimension,
		metric,
		mono = false,
		onpick,
		testid
	}: {
		title: string;
		rows: Row[];
		dimension: string;
		metric: string;
		mono?: boolean;
		onpick?: (value: string) => void;
		testid?: string;
	} = $props();

	const empty = $derived(emptyValue(dimension));
	const max = $derived(Math.max(1, ...rows.map((row) => Number(row[metric] ?? 0))));
</script>

<Card {title} flush>
	{#snippet actions()}
		<span class="text-[13px] text-gray-11">{metricLabel(metric)}</span>
	{/snippet}
	{#if rows.length === 0}
		<p class="px-4 py-3 text-sm text-gray-11">{m.analytics_list_empty()}</p>
	{:else}
		<ul class="grid py-1.5" data-testid={testid}>
			{#each rows as row, i (i)}
				{@const value = row[dimension]}
				{@const name =
					value === null || value === undefined || value === '' ? empty : String(value)}
				{@const amount = Number(row[metric] ?? 0)}
				<li>
					<button
						type="button"
						class="group grid w-full gap-1 px-4 py-1.5 text-left hover:bg-gray-2 focus-visible:bg-gray-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset disabled:cursor-default disabled:hover:bg-transparent"
						disabled={!onpick || value === null || value === undefined || value === ''}
						onclick={() => onpick?.(String(value))}
					>
						<!-- The name keeps the visible text (WCAG 2.5.3): "Show only" + the row as read. -->
						{#if onpick && !(value === null || value === undefined || value === '')}
							<span class="sr-only">{m.av2_filter_by_prefix()}</span>
						{/if}
						<span class="flex items-baseline gap-3 text-[13px]">
							<span
								class={cn(
									'min-w-0 flex-1 truncate group-enabled:group-hover:text-accent-text',
									mono && 'font-mono text-[12.5px]',
									name === empty && 'text-gray-11'
								)}
							>
								{name}
							</span>
							<span class="font-medium tabular-nums">{formatMetric(metric, amount)}</span>
						</span>
						<span class="block h-1.5" aria-hidden="true">
							<span
								class="block h-full min-w-0.5 rounded-r-[3px] bg-[color-mix(in_oklab,var(--chart-1)_28%,transparent)]"
								style:width="{(amount / max) * 100}%"
							></span>
						</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</Card>
