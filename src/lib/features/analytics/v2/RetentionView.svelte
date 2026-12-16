<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatNumber, inTimeZone, percentOf } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { rangeOf, retentionQuery, type Actor, type RetentionBody } from './api';
	import DataNote from './DataNote.svelte';
	import ScopeBar, { SELECT } from './ScopeBar.svelte';
	import { scope } from './scope.svelte.js';
	import StepInput, { stepOf, type StepDraft } from './StepInput.svelte';

	/** Of those who started in a period, how many came back in each period after. */
	let { environmentId }: { environmentId: string } = $props();

	type Unit = 'day' | 'week' | 'month';
	let start = $state<StepDraft>({ kind: 'event', value: 'signup' });
	let back = $state<StepDraft>({ kind: 'page', value: '' });
	let period = $state<Unit>('week');
	let by = $state<Actor>('user');

	const ready = $derived(
		stepOf(start) !== null && (back.value.trim() === '' || stepOf(back) !== null)
	);
	let asked = $state<Omit<RetentionBody, 'range'> | null>(null);
	const body = $derived<RetentionBody | null>(asked && { ...asked, range: rangeOf(scope.range) });
	const retention = createQuery(() =>
		retentionQuery(environmentId, body ?? { range: rangeOf('7d') }, body !== null)
	);

	function show(event: SubmitEvent) {
		event.preventDefault();
		const first = stepOf(start);
		if (!ready || !first) return;
		const again = back.value.trim() === '' ? null : stepOf(back);
		asked = { start: first, ...(again ? { return: again } : {}), period, by };
	}

	const PERIOD: Record<Unit, (n: number) => string> = {
		day: (n) => m.av2_period_day_n({ n }),
		week: (n) => m.av2_period_week_n({ n }),
		month: (n) => m.av2_period_month_n({ n })
	};
	const cohortName = $derived(
		asked?.period === 'month'
			? inTimeZone({ month: 'short', year: 'numeric' }, 'UTC')
			: inTimeZone({ day: 'numeric', month: 'short' }, 'UTC')
	);
	/** Blue that deepens with the share; text turns white where the blue is deep. */
	const shade = (share: number) =>
		`color-mix(in oklab, var(--chart-1) ${Math.round(share * 85)}%, transparent)`;
</script>

<ScopeBar filters={false} />

<div class="grid gap-6">
	<Card title={m.av2_retention_question()}>
		<form class="grid gap-3" onsubmit={show}>
			<div class="grid gap-2 sm:grid-cols-[8rem_1fr] sm:items-center">
				<span class="text-[13px] text-gray-11">{m.av2_retention_start()}</span>
				<StepInput bind:step={start} label={m.av2_retention_start()} />
				<span class="text-[13px] text-gray-11">{m.av2_retention_return()}</span>
				<div class="flex items-center gap-2">
					<StepInput bind:step={back} label={m.av2_retention_return()} />
				</div>
			</div>
			<div class="flex flex-wrap items-center gap-x-4 gap-y-3">
				<label class="flex items-center gap-2 text-[13px] text-gray-11">
					{m.av2_period()}
					<select class={SELECT} bind:value={period}>
						<option value="day">{m.av2_period_day()}</option>
						<option value="week">{m.av2_period_week()}</option>
						<option value="month">{m.av2_period_month()}</option>
					</select>
				</label>
				<label class="flex items-center gap-2 text-[13px] text-gray-11">
					{m.av2_count()}
					<select class={SELECT} bind:value={by}>
						<option value="user">{m.av2_by_user()}</option>
						<option value="visitor">{m.av2_by_visitor()}</option>
					</select>
				</label>
				<Button type="submit" class="ml-auto" disabled={!ready}>{m.av2_retention_show()}</Button>
			</div>
		</form>
	</Card>

	{#if body}
		{#if retention.isPending}
			<RowsSkeleton rows={5} columns={6} />
		{:else if retention.isError}
			<QueryError error={retention.error} retry={() => retention.refetch()} />
		{:else}
			{@const data = retention.data}
			{@const width = Math.max(1, ...data.cohorts.map((c) => c.returned.length))}
			{#if data.cohorts.length === 0}
				<EmptyState
					title={m.av2_retention_empty()}
					note={asked?.by === 'visitor' ? m.av2_retention_visitor_note() : undefined}
				/>
			{:else}
				<div class="overflow-x-auto rounded-lg border border-line bg-sheet">
					<table
						class="border-separate border-spacing-0.5 p-2 text-[13px]"
						data-testid="retention-grid"
					>
						<thead class="text-gray-11">
							<tr>
								<th scope="col" class="px-2 py-1.5 text-left font-medium">{m.av2_cohort()}</th>
								<th scope="col" class="px-2 py-1.5 text-right font-medium">
									{m.av2_cohort_size()}
								</th>
								{#each { length: width } as _, k (k)}
									<th scope="col" class="px-2 py-1.5 text-center font-medium tabular-nums">
										{PERIOD[data.period](k)}
									</th>
								{/each}
							</tr>
						</thead>
						<tbody>
							{#each data.cohorts as cohort (cohort.cohort)}
								<tr>
									<th scope="row" class="px-2 py-1.5 text-left font-normal whitespace-nowrap">
										{cohortName(`${cohort.cohort}T00:00:00Z`)}
									</th>
									<td class="px-2 py-1.5 text-right tabular-nums">{formatNumber(cohort.size)}</td>
									{#each { length: width } as _, k (k)}
										{@const count = cohort.returned[k]}
										{#if count === undefined}
											<td></td>
										{:else}
											{@const share = cohort.size ? count / cohort.size : 0}
											<td
												class="min-w-14 rounded-[3px] px-2 py-1.5 text-center tabular-nums"
												class:text-white={share > 0.55}
												style:background-color={shade(share)}
												data-tooltip={m.av2_returned({ count: formatNumber(count) })}
											>
												{percentOf(share)}
											</td>
										{/if}
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				{#if asked?.by === 'visitor'}
					<p class="text-[13px] text-gray-11">{m.av2_retention_visitor_note()}</p>
				{/if}
			{/if}
			<DataNote estimated={data.estimated} until={null} />
		{/if}
	{:else}
		<EmptyState title={m.av2_retention_start_note()} />
	{/if}
</div>
