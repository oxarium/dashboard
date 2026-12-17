<script lang="ts">
	import Paged from '#lib/components/ui/table/Paged.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatNumber, percentOf } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import { createQuery } from '@tanstack/svelte-query';
	import {
		DIMENSIONS,
		funnelQuery,
		rangeOf,
		type Actor,
		type FunnelBody,
		type FunnelOrder,
		type FunnelStep
	} from './api';
	import DataNote from './DataNote.svelte';
	import { seconds } from './format';
	import { DIMENSION_LABEL, NONE } from './labels';
	import ScopeBar, { SELECT } from './ScopeBar.svelte';
	import { scope } from './scope.svelte.js';
	import StepInput, { stepOf, type StepDraft } from './StepInput.svelte';

	/** How many go from one step to the next, and how long it takes them. */
	let { environmentId }: { environmentId: string } = $props();

	const WINDOWS = ['30m', '1h', '1d', '7d', '30d'] as const;
	const WINDOW_LABEL: Record<(typeof WINDOWS)[number], () => string> = {
		'30m': m.av2_window_30m,
		'1h': m.av2_window_1h,
		'1d': m.av2_window_1d,
		'7d': m.av2_window_7d,
		'30d': m.av2_window_30d
	};

	let steps = $state<StepDraft[]>([
		{ kind: 'page', value: '/' },
		{ kind: 'page', value: '/pricing' },
		{ kind: 'event', value: 'signup' }
	]);
	let window = $state<(typeof WINDOWS)[number]>('1d');
	let order = $state<FunnelOrder>('ordered');
	let by = $state<Actor>('visitor');
	let breakdown = $state('');

	const parsed = $derived(steps.map(stepOf));
	const ready = $derived(parsed.length >= 2 && parsed.every((step) => step !== null));
	// The funnel is asked for when shown, not on every keystroke.
	let asked = $state<Omit<FunnelBody, 'range' | 'filters'> | null>(null);
	const body = $derived<FunnelBody | null>(
		asked && {
			...asked,
			range: rangeOf(scope.range),
			...(scope.filters.length ? { filters: scope.filters } : {})
		}
	);
	const funnel = createQuery(() => ({
		...funnelQuery(environmentId, body ?? { range: rangeOf('7d'), steps: [] }, body !== null)
	}));

	function show(event: SubmitEvent) {
		event.preventDefault();
		if (!ready) return;
		asked = {
			steps: parsed.filter((step) => step !== null),
			window,
			order,
			by,
			...(breakdown ? { breakdown } : {})
		};
	}

	const stepName = (i: number) => {
		const step = asked?.steps[i];
		if (!step) return '';
		return step.page ?? step.event ?? '';
	};
	const median = (step: FunnelStep) =>
		step.median_seconds === null ? '–' : seconds(step.median_seconds);
</script>

<ScopeBar />

<div class="grid gap-6">
	<Card title={m.av2_funnel_steps()}>
		<form class="grid gap-3" onsubmit={show}>
			<ol class="grid gap-2">
				{#each steps as _, i (i)}
					<li class="flex items-center gap-2" data-testid="funnel-step-input">
						<span
							class="grid size-6 shrink-0 place-items-center rounded-full bg-accent-subtle text-xs font-medium text-accent-text tabular-nums"
							aria-hidden="true"
						>
							{i + 1}
						</span>
						<StepInput bind:step={steps[i]!} label={m.av2_step_n({ n: i + 1 })} />
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label={m.av2_step_remove({ n: i + 1 })}
							disabled={steps.length <= 2}
							onclick={() => (steps = steps.filter((_, k) => k !== i))}
						>
							<XIcon />
						</Button>
					</li>
				{/each}
			</ol>
			<div class="flex flex-wrap items-center gap-x-4 gap-y-3">
				<Button
					variant="outline"
					size="sm"
					disabled={steps.length >= 8}
					onclick={() => (steps = [...steps, { kind: 'event', value: '' }])}
				>
					<PlusIcon />
					{m.av2_step_add()}
				</Button>
				<label class="flex items-center gap-2 text-[13px] text-gray-11">
					{m.av2_window()}
					<select class={SELECT} bind:value={window}>
						{#each WINDOWS as option (option)}
							<option value={option}>{WINDOW_LABEL[option]()}</option>
						{/each}
					</select>
				</label>
				<label class="flex items-center gap-2 text-[13px] text-gray-11">
					{m.av2_order()}
					<select class={SELECT} bind:value={order}>
						<option value="ordered">{m.av2_order_ordered()}</option>
						<option value="strict">{m.av2_order_strict()}</option>
						<option value="any">{m.av2_order_any()}</option>
					</select>
				</label>
				<label class="flex items-center gap-2 text-[13px] text-gray-11">
					{m.av2_count()}
					<select class={SELECT} bind:value={by}>
						<option value="visitor">{m.av2_by_visitor()}</option>
						<option value="user">{m.av2_by_user()}</option>
					</select>
				</label>
				<label class="flex items-center gap-2 text-[13px] text-gray-11">
					{m.av2_breakdown()}
					<select class={SELECT} bind:value={breakdown}>
						<option value="">{m.av2_breakdown_none()}</option>
						{#each DIMENSIONS as dimension (dimension)}
							<option value={dimension}>{DIMENSION_LABEL[dimension]()}</option>
						{/each}
					</select>
				</label>
				<Button type="submit" class="ml-auto" disabled={!ready}>{m.av2_funnel_show()}</Button>
			</div>
		</form>
	</Card>

	{#if body}
		<Card title={m.av2_conversion()} flush>
			{#if funnel.isPending}
				<div class="p-5"><RowsSkeleton rows={3} columns={4} /></div>
			{:else if funnel.isError}
				<div class="p-5"><QueryError error={funnel.error} retry={() => funnel.refetch()} /></div>
			{:else}
				{@const data = funnel.data}
				{@const first = data.steps[0]?.actors ?? 0}
				{#if first === 0}
					<div class="px-5 py-2"><EmptyState title={m.av2_funnel_empty()} /></div>
				{:else}
					<ol class="grid" data-testid="funnel-steps">
						{#each data.steps as step, i (step.step)}
							<li class="grid gap-2 border-b border-line px-5 py-3 last:border-0">
								<div class="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px]">
									<span class="w-6 text-gray-11 tabular-nums">{i + 1}</span>
									<span class="min-w-0 flex-1 truncate font-mono text-[12.5px]">{stepName(i)}</span>
									<span class="tabular-nums">
										{m.av2_actors({ count: formatNumber(step.actors) })}
									</span>
									<span class="w-16 text-right font-semibold tabular-nums">
										{percentOf(step.conversion)}
									</span>
								</div>
								<div class="ml-10 h-2 rounded-full bg-gray-3" aria-hidden="true">
									<div
										class="h-full rounded-full bg-[var(--chart-1)]"
										style:width="{step.conversion * 100}%"
									></div>
								</div>
								{#if i > 0}
									<p class="ml-10 text-[13px] text-gray-11">
										{m.av2_from_previous({
											share: percentOf(step.conversion_from_previous),
											time: median(step)
										})}
									</p>
								{/if}
							</li>
						{/each}
					</ol>
				{/if}
				<DataNote estimated={data.estimated} until={null} footer />
			{/if}
		</Card>
		{#if funnel.data && (funnel.data.steps[0]?.actors ?? 0) > 0 && funnel.data.breakdown && asked?.breakdown}
			{@const data = funnel.data}
			<Card
				title={DIMENSION_LABEL[asked.breakdown as keyof typeof DIMENSION_LABEL]?.() ??
					asked.breakdown}
				flush
			>
				<div class="relative overflow-x-auto">
					<Paged>
						<table
							class="w-full text-[13px] [&_:is(th,td):first-child]:pl-5 [&_:is(th,td):last-child]:pr-5 [&_tbody_tr]:h-11 [&_thead_tr]:h-10"
							data-testid="funnel-breakdown"
						>
							<thead class="border-b border-line text-left text-gray-11">
								<tr>
									<th scope="col" class="px-4 py-2 font-medium"></th>
									{#each data.steps as step, i (step.step)}
										<th scope="col" class="px-4 py-2 text-right font-medium">
											{m.av2_step_n({ n: i + 1 })}
										</th>
									{/each}
								</tr>
							</thead>
							<tbody>
								{#each data.breakdown as part, k (k)}
									<tr class="border-b border-line last:border-0">
										<th
											scope="row"
											class={cn(
												'max-w-60 truncate px-4 py-1.5 text-left font-normal',
												part.value === null && 'text-gray-11'
											)}
											data-tooltip={part.value ?? undefined}
										>
											{part.value ?? NONE()}
										</th>
										{#each part.steps as step (step.step)}
											<td class="px-4 py-1.5 text-right tabular-nums">
												{step.step === 0 ? formatNumber(step.actors) : percentOf(step.conversion)}
											</td>
										{/each}
									</tr>
								{/each}
							</tbody>
						</table>
					</Paged>
				</div>
			</Card>
		{/if}
	{/if}
</div>
