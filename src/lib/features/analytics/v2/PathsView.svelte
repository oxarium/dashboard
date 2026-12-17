<script lang="ts">
	import Paged from '#lib/components/ui/table/Paged.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { formatNumber, percentOf } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import TableIcon from '@lucide/svelte/icons/table-2';
	import WorkflowIcon from '@lucide/svelte/icons/workflow';
	import { createQuery } from '@tanstack/svelte-query';
	import { pathsQuery, rangeOf, type PathsBody } from './api';
	import DataNote from './DataNote.svelte';
	import { nodeLabel } from './labels';
	import Sankey from './Sankey.svelte';
	import ScopeBar, { SELECT } from './ScopeBar.svelte';
	import { scope } from './scope.svelte.js';
	import StepInput, { stepOf, type StepDraft } from './StepInput.svelte';

	/** Where sessions go after a page or event (or came from before it). */
	let { environmentId }: { environmentId: string } = $props();

	let from = $state<StepDraft>({ kind: 'page', value: '/' });
	let direction = $state<'next' | 'previous'>('next');
	let steps = $state(3);
	let asTable = $state(false);

	const ready = $derived(stepOf(from) !== null);
	let asked = $state<Omit<PathsBody, 'range'> | null>(null);
	const body = $derived<PathsBody | null>(
		asked && {
			...asked,
			range: rangeOf(scope.range),
			...(scope.filters.length ? { filters: scope.filters } : {})
		}
	);
	const paths = createQuery(() =>
		pathsQuery(environmentId, body ?? { range: rangeOf('7d'), from: { page: '/' } }, body !== null)
	);

	function show(event: SubmitEvent) {
		event.preventDefault();
		const step = stepOf(from);
		if (!step) return;
		asked = { from: step, direction, steps };
	}
</script>

<ScopeBar />

<div class="grid gap-6">
	<Card title={m.av2_paths_question()}>
		<form class="flex flex-wrap items-center gap-x-4 gap-y-3" onsubmit={show}>
			<select class={SELECT} bind:value={direction} aria-label={m.av2_paths_direction()}>
				<option value="next">{m.av2_paths_after()}</option>
				<option value="previous">{m.av2_paths_before()}</option>
			</select>
			<div class="flex min-w-64 flex-1">
				<StepInput bind:step={from} label={m.av2_paths_from()} />
			</div>
			<label class="flex items-center gap-2 text-[13px] text-gray-11">
				{m.av2_paths_steps()}
				<select class={SELECT} bind:value={steps}>
					{#each [1, 2, 3, 4, 5] as n (n)}
						<option value={n}>{n}</option>
					{/each}
				</select>
			</label>
			<Button type="submit" disabled={!ready}>{m.av2_paths_show()}</Button>
		</form>
	</Card>

	{#if body && asked}
		<Card
			title={paths.data && paths.data.sessions > 0
				? m.av2_paths_sessions({ count: formatNumber(paths.data.sessions) })
				: m.av2_results()}
			flush
		>
			{#snippet actions()}
				{#if paths.data && paths.data.sessions > 0}
					<Button
						variant="ghost"
						size="icon-sm"
						aria-pressed={asTable}
						aria-label={asTable ? m.chart_show_chart() : m.chart_show_table()}
						data-tooltip={asTable ? m.chart_show_chart() : m.chart_show_table()}
						onclick={() => (asTable = !asTable)}
					>
						{#if asTable}<WorkflowIcon />{:else}<TableIcon />{/if}
					</Button>
				{/if}
			{/snippet}
			{#if paths.isPending}
				<div class="p-5"><Skeleton class="h-80" /></div>
			{:else if paths.isError}
				<div class="p-5"><QueryError error={paths.error} retry={() => paths.refetch()} /></div>
			{:else}
				{@const data = paths.data}
				{#if data.sessions === 0}
					<div class="px-5 py-2"><EmptyState title={m.av2_paths_empty()} /></div>
				{:else}
					{#if asTable}
						<Paged>
							<table
								class="w-full text-[13px] [&_:is(th,td):first-child]:pl-5 [&_:is(th,td):last-child]:pr-5 [&_tbody_tr]:h-11 [&_thead_tr]:h-10"
								data-testid="paths-table"
							>
								<thead class="border-b border-line text-left text-gray-11">
									<tr>
										<th scope="col" class="py-2 pr-4 font-medium">{m.av2_paths_step()}</th>
										<th scope="col" class="py-2 pr-4 font-medium">{m.av2_paths_edge_from()}</th>
										<th scope="col" class="py-2 pr-4 font-medium">{m.av2_paths_edge_to()}</th>
										<th scope="col" class="py-2 text-right font-medium">
											{m.av2_metric_sessions()}
										</th>
									</tr>
								</thead>
								<tbody>
									{#each data.edges as edge, i (i)}
										<tr class="border-b border-line last:border-0">
											<td class="py-1.5 pr-4 tabular-nums">{edge.step}</td>
											<td class="py-1.5 pr-4 font-mono text-[12.5px]">{nodeLabel(edge.from)}</td>
											<td class="py-1.5 pr-4 font-mono text-[12.5px]">{nodeLabel(edge.to)}</td>
											<td class="py-1.5 text-right tabular-nums">
												{formatNumber(edge.sessions)}
												<span class="text-gray-11">
													({percentOf(edge.sessions / data.sessions)})
												</span>
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</Paged>
					{:else}
						<div class="p-5">
							<Sankey
								from={asked.from.event !== undefined
									? { event: asked.from.event }
									: { page: asked.from.page ?? '' }}
								sessions={data.sessions}
								edges={data.edges}
								direction={data.direction}
							/>
						</div>
					{/if}
				{/if}
				<DataNote estimated={data.estimated} until={null} footer />
			{/if}
		</Card>
	{/if}
</div>
