<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import type { Snippet } from 'svelte';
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
		testid,
		switcher
	}: {
		title: string;
		rows: Row[];
		dimension: string;
		metric: string;
		mono?: boolean;
		onpick?: (value: string) => void;
		testid?: string;
		/** In the header instead of the metric's name: which list of the card is shown. */
		switcher?: Snippet;
	} = $props();

	const empty = $derived(emptyValue(dimension));
	const max = $derived(Math.max(1, ...rows.map((row) => Number(row[metric] ?? 0))));
</script>

<Card {title} flush>
	{#snippet actions()}
		{#if switcher}{@render switcher()}{:else}
			<span class="text-[13px] text-gray-11">{metricLabel(metric)}</span>
		{/if}
	{/snippet}
	{#if rows.length === 0}
		<p class="px-5 py-4 text-sm text-gray-11">{m.analytics_list_empty()}</p>
	{:else}
		<ul class="grid divide-y divide-line" data-testid={testid}>
			{#each rows as row, i (i)}
				{@const value = row[dimension]}
				{@const name =
					value === null || value === undefined || value === '' ? empty : String(value)}
				{@const amount = Number(row[metric] ?? 0)}
				<li>
					<button
						type="button"
						class="group grid w-full px-5 py-2 text-left hover:bg-gray-2 focus-visible:bg-gray-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset disabled:cursor-default disabled:hover:bg-transparent"
						disabled={!onpick || value === null || value === undefined || value === ''}
						onclick={() => onpick?.(String(value))}
					>
						<!-- The name keeps the visible text (WCAG 2.5.3): "Show only" + the row as read. -->
						{#if onpick && !(value === null || value === undefined || value === '')}
							<span class="sr-only">{m.av2_filter_by_prefix()}</span>
						{/if}
						<!-- Against the list's largest row: a soft terracotta fill behind the row, so the
						     name, its share and its number are read as one line. -->
						<span class="relative flex items-center gap-3 text-sm">
							<span
								class="absolute -inset-y-1 -left-2 rounded-sm bg-accent-9/12"
								style:width="calc({(amount / max) * 100}% + 0.5rem)"
								aria-hidden="true"
							></span>
							<span
								class={cn(
									'relative min-w-0 flex-1 truncate group-enabled:group-hover:text-accent-text',
									mono && 'font-mono text-[13px]',
									name === empty && 'text-gray-11'
								)}
							>
								{name}
							</span>
							<span class="relative w-12 shrink-0 text-right tabular-nums">
								{formatMetric(metric, amount)}
							</span>
						</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</Card>
