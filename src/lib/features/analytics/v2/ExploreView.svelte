<script lang="ts">
	import Paged from '#lib/components/ui/table/Paged.svelte';
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { inTimeZone } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import XIcon from '@lucide/svelte/icons/x';
	import { createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { DIMENSIONS, METRICS, PROP_KEY, exploreQuery, rangeOf, type V2Query } from './api';
	import DataNote from './DataNote.svelte';
	import { formatMetric, isCount, tickMetric } from './format';
	import { chartPoints, type Interval } from './series';
	import { DIMENSION_LABEL, METRIC_LABEL, NONE, fieldLabel, metricLabel } from './labels';
	import ScopeBar, { INPUT, SELECT } from './ScopeBar.svelte';
	import { scope } from './scope.svelte.js';

	/** Any measure, by up to three dimensions or custom properties, under the filters above. */
	let { environmentId }: { environmentId: string } = $props();

	let metrics = $state<string[]>(['visitors', 'events']);
	let dimensions = $state<string[]>(['name']);
	let charted = $state('visitors');
	// Adding a breakdown by a custom property: its key.
	let propKey = $state('');

	const interval: Interval = $derived(
		scope.range === '24h' ? 'hour' : scope.range === '12mo' ? 'month' : 'day'
	);
	const body = $derived<V2Query>({
		range: rangeOf(scope.range),
		compare: 'none',
		metrics,
		dimensions,
		interval,
		...(scope.filters.length ? { filters: scope.filters } : {}),
		order_by: [{ metric: metrics[0]!, dir: 'desc' }],
		limit: 100
	});
	const answer = createQuery(() => ({
		...exploreQuery(environmentId, body, metrics.length > 0),
		placeholderData: keepPreviousData
	}));

	const shown = $derived(metrics.includes(charted) ? charted : (metrics[0] ?? 'visitors'));
	const points = $derived(
		chartPoints(answer.data?.series, shown, {
			range: scope.range,
			interval,
			timeZone: scope.timeZone
		})
	);
	const when = $derived(
		scope.range === '24h'
			? inTimeZone({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, 'UTC')
			: scope.range === '12mo'
				? inTimeZone({ month: 'short', year: '2-digit' }, 'UTC')
				: inTimeZone({ day: 'numeric', month: 'short' }, 'UTC')
	);

	function addMetric(value: string) {
		if (value && !metrics.includes(value) && metrics.length < 6) metrics = [...metrics, value];
	}
	function addDimension(value: string) {
		if (value && !dimensions.includes(value) && dimensions.length < 3)
			dimensions = [...dimensions, value];
	}
	function addProp(event: SubmitEvent) {
		event.preventDefault();
		const key = propKey.trim();
		if (!PROP_KEY.test(key)) return;
		addDimension(`prop:${key}`);
		propKey = '';
	}
	/** Values that are identifiers: event names, paths, property values. */
	const code = (dimension: string) =>
		['name', 'goal', 'path', 'entry_page', 'exit_page', 'host'].includes(dimension) ||
		dimension.startsWith('prop:');
	const show = (value: unknown) =>
		value === null || value === undefined || value === '' ? NONE() : String(value);
</script>

<ScopeBar />

<div class="grid gap-6">
	<Card title={m.av2_question()}>
		<div class="grid gap-4">
			<div class="flex flex-wrap items-center gap-2" role="group" aria-label={m.av2_measures()}>
				<span class="w-28 text-[13px] text-gray-11">{m.av2_measures()}</span>
				{#each metrics as metric (metric)}
					<span
						class="flex h-7 items-center gap-1 rounded-md border border-line pr-0.5 pl-2.5 text-[13px]"
						data-testid="explore-metric"
					>
						{metricLabel(metric)}
						<Button
							variant="ghost"
							size="icon-xs"
							aria-label={m.av2_remove({ name: metricLabel(metric) })}
							disabled={metrics.length === 1}
							onclick={() => (metrics = metrics.filter((x) => x !== metric))}
						>
							<XIcon />
						</Button>
					</span>
				{/each}
				{#if metrics.length < 6}
					<select
						class={SELECT}
						aria-label={m.av2_measure_add()}
						value=""
						onchange={(event) => {
							addMetric(event.currentTarget.value);
							event.currentTarget.value = '';
						}}
					>
						<option value="" disabled>{m.av2_measure_add()}</option>
						{#each METRICS.filter((x) => !metrics.includes(x)) as metric (metric)}
							<option value={metric}>{METRIC_LABEL[metric]()}</option>
						{/each}
					</select>
				{/if}
			</div>

			<div class="flex flex-wrap items-center gap-2" role="group" aria-label={m.av2_breakdown()}>
				<span class="w-28 text-[13px] text-gray-11">{m.av2_breakdown()}</span>
				{#each dimensions as dimension (dimension)}
					<span
						class={cn(
							'flex h-7 items-center gap-1 rounded-md border border-line pr-0.5 pl-2.5 text-[13px]',
							dimension.startsWith('prop:') && 'font-mono text-[12.5px]'
						)}
						data-testid="explore-dimension"
					>
						{fieldLabel(dimension)}
						<Button
							variant="ghost"
							size="icon-xs"
							aria-label={m.av2_remove({ name: fieldLabel(dimension) })}
							onclick={() => (dimensions = dimensions.filter((x) => x !== dimension))}
						>
							<XIcon />
						</Button>
					</span>
				{/each}
				{#if dimensions.length < 3}
					<select
						class={SELECT}
						aria-label={m.av2_breakdown_add()}
						value=""
						onchange={(event) => {
							addDimension(event.currentTarget.value);
							event.currentTarget.value = '';
						}}
					>
						<option value="" disabled>{m.av2_breakdown_add()}</option>
						{#each DIMENSIONS.filter((x) => !dimensions.includes(x)) as dimension (dimension)}
							<option value={dimension}>{DIMENSION_LABEL[dimension]()}</option>
						{/each}
					</select>
					<form class="flex items-center gap-1" onsubmit={addProp}>
						<input
							class="{INPUT} w-36 font-mono"
							bind:value={propKey}
							placeholder={m.av2_property_key()}
							aria-label={m.av2_breakdown_property()}
							autocomplete="off"
							spellcheck="false"
						/>
						<Button
							type="submit"
							variant="outline"
							size="sm"
							disabled={!PROP_KEY.test(propKey.trim())}
						>
							{m.av2_add()}
						</Button>
					</form>
				{/if}
			</div>
		</div>
	</Card>

	<Card title={m.av2_results()} flush>
		{#if answer.isPending}
			<div class="p-5"><RowsSkeleton rows={6} columns={3} /></div>
		{:else if answer.isError}
			<div class="p-5"><QueryError error={answer.error} retry={() => answer.refetch()} /></div>
		{:else}
			{@const data = answer.data}
			<div
				class={cn('transition-opacity', answer.isPlaceholderData && 'opacity-60')}
				aria-busy={answer.isPlaceholderData}
			>
				{#if points.length > 0}
					<section aria-label={metricLabel(shown)} class="border-b border-line p-5">
						<AreaChart
							{points}
							name={metricLabel(shown)}
							format={(value) => formatMetric(shown, value)}
							tick={(value) => tickMetric(shown, value)}
							{when}
							integer={isCount(shown)}
							height={200}
						>
							{#snippet header()}
								{#if metrics.length > 1}
									<fieldset>
										<legend class="sr-only">{m.analytics_metric()}</legend>
										<div class="picks">
											{#each metrics as option (option)}
												<label class="pick">
													<input
														type="radio"
														name="analytics-explore-chart"
														value={option}
														checked={shown === option}
														class="sr-only"
														onchange={() => (charted = option)}
													/>
													{metricLabel(option)}
												</label>
											{/each}
										</div>
									</fieldset>
								{/if}
							{/snippet}
						</AreaChart>
					</section>
				{/if}

				{#if dimensions.length > 0 && (data.rows ?? []).length === 0}
					<div class="px-5 py-2"><EmptyState title={m.av2_no_rows()} /></div>
				{:else}
					<div class="overflow-x-auto">
						<Paged>
							<table
								class="w-full text-[13px] [&_:is(th,td):first-child]:pl-5 [&_:is(th,td):last-child]:pr-5 [&_tbody_td]:h-11"
								data-testid="explore-rows"
							>
								<thead class="border-b border-line text-left text-gray-11">
									<tr class="h-10">
										{#if dimensions.length === 0}
											<td class="px-4 py-2"></td>
										{/if}
										{#each dimensions as dimension (dimension)}
											<th scope="col" class="px-4 py-2 font-medium">{fieldLabel(dimension)}</th>
										{/each}
										{#each metrics as metric (metric)}
											<th scope="col" class="px-4 py-2 text-right font-medium">
												{metricLabel(metric)}
											</th>
										{/each}
									</tr>
								</thead>
								<tbody>
									{#each data.rows ?? [] as row, i (i)}
										<tr class="border-b border-line last:border-0">
											{#each dimensions as dimension (dimension)}
												{@const value = row[dimension]}
												<td
													class={cn(
														'max-w-80 truncate px-4 py-1.5',
														code(dimension) && 'font-mono text-[12.5px]'
													)}
												>
													{#if value === null || value === undefined || value === ''}
														<span class="text-gray-11">{NONE()}</span>
													{:else}
														<button
															type="button"
															class="max-w-full truncate text-left hover:text-accent-text"
															data-tooltip={show(value)}
															aria-label={m.av2_filter_by({ value: show(value) })}
															onclick={() =>
																scope.add({ field: dimension, op: 'eq', value: String(value) })}
														>
															{value}
														</button>
													{/if}
												</td>
											{/each}
											{#each metrics as metric (metric)}
												<td class="px-4 py-1.5 text-right tabular-nums">
													{formatMetric(metric, row[metric])}
												</td>
											{/each}
										</tr>
									{/each}
								</tbody>
								<tfoot class="border-t border-line font-medium">
									<tr class="h-11">
										<th scope="row" class="px-4 py-2 text-left" colspan={dimensions.length || 1}>
											{m.av2_total()}
										</th>
										{#each metrics as metric (metric)}
											<td class="px-4 py-2 text-right tabular-nums">
												{formatMetric(metric, data.totals[metric])}
											</td>
										{/each}
									</tr>
								</tfoot>
							</table>
						</Paged>
					</div>
				{/if}
				<DataNote estimated={data.estimated} until={data.data_until} footer />
			</div>
		{/if}
	</Card>
</div>
