<script lang="ts">
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { change, compactMoney, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { summaryQuery } from './api.js';

	/**
	 * The workspace's last seven days in four numbers: who signed up, who came back, what was
	 * earned (beside the week before) and who visited. A part the instance does not count is
	 * left out rather than shown as zero.
	 */
	let { workspaceId }: { workspaceId: string } = $props();

	const week = createQuery(() => summaryQuery(workspaceId, '7d'));

	type Cell = { id: string; label: string; value: string; vs?: string };
	const cells = $derived.by((): Cell[] => {
		const s = week.data;
		if (!s) return [];
		const list: Cell[] = [];
		if (s.users) {
			list.push({
				id: 'new-users',
				label: m.activity_new_users(),
				value: formatNumber(s.users.new)
			});
			list.push({
				id: 'active-users',
				label: m.activity_active_users(),
				value: formatNumber(s.users.active)
			});
		}
		// One cell per currency; the week before says how it moved.
		for (const line of s.revenue ?? []) {
			const moved = change(line.amount, line.previous);
			list.push({
				id: `revenue-${line.currency}`,
				label: m.activity_revenue(),
				value: compactMoney(line.amount, line.currency),
				vs:
					line.previous <= 0
						? line.amount > 0
							? m.activity_vs_new()
							: undefined
						: line.amount === line.previous
							? m.activity_vs_same()
							: line.amount > line.previous
								? m.activity_vs_up({ percent: (moved ?? '').replace(/^\+/, '') })
								: m.activity_vs_down({ percent: (moved ?? '').replace(/^[-−]/, '') })
			});
		}
		if (s.traffic)
			list.push({
				id: 'visitors',
				label: m.activity_visitors(),
				value: formatNumber(s.traffic.visitors)
			});
		return list;
	});
	// A week with nothing in it says so in one line instead of a row of zeros.
	const quiet = $derived(
		week.data !== undefined &&
			!(week.data.users?.new || week.data.users?.active || week.data.traffic?.visitors) &&
			!(week.data.revenue ?? []).some((line) => line.amount > 0)
	);
	const headingId = $props.id();
</script>

<section aria-labelledby={headingId} class="card" data-testid="activity">
	<header class="flex min-h-14 items-center justify-between gap-3 px-5 sm:px-6">
		<h2 id={headingId} class="text-[15px] font-semibold">{m.activity_title()}</h2>
		<span class="text-[13px] text-gray-11">{m.activity_period()}</span>
	</header>
	{#if week.isPending}
		<div class="grid gap-4 border-t border-line p-5 sm:grid-cols-4" aria-busy="true">
			<Skeleton class="h-16" /><Skeleton class="h-16" /><Skeleton class="h-16" /><Skeleton
				class="h-16"
			/>
		</div>
	{:else if week.isError}
		<div class="border-t border-line p-5">
			<QueryError error={week.error} retry={() => week.refetch()} />
		</div>
	{:else if cells.length === 0 || quiet}
		<p class="border-t border-line px-5 py-6 text-sm text-gray-11 sm:px-6">{m.activity_none()}</p>
	{:else}
		<dl
			class="grid border-t border-line sm:grid-cols-2 lg:grid-cols-4 [&>div]:border-line max-sm:[&>div+div]:border-t lg:[&>div+div]:border-l sm:max-lg:[&>div:nth-child(2n)]:border-l sm:max-lg:[&>div:nth-child(n+3)]:border-t"
		>
			{#each cells as cell (cell.id)}
				<div class="grid content-start gap-1 px-5 py-4 sm:px-6" data-cell={cell.id}>
					<dt class="text-[13px] text-gray-11">{cell.label}</dt>
					<dd class="font-display text-stat tabular-nums">{cell.value}</dd>
					{#if cell.vs}
						<dd class="text-[13px] text-gray-11">{cell.vs}</dd>
					{/if}
				</div>
			{/each}
		</dl>
	{/if}
</section>
