<script lang="ts">
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber, money, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		changePlan,
		invoicesQuery,
		isUpgrade,
		planQuery,
		recentMonths,
		usageQuery,
		wibMonth,
		type PlatformInvoiceLine,
		type PlatformPlan
	} from './api';
	import {
		limitsRows,
		lineText,
		meterHint,
		meterLabel,
		planName,
		priceText,
		quantityText
	} from './text';

	let { workspaceId }: { workspaceId: string } = $props();

	const shell = useShell();
	const owner = $derived(shell.can('owner'));
	const admin = $derived(shell.can('admin'));

	const plan = createQuery(() => planQuery(workspaceId));
	const months = recentMonths(12);
	let month = $state(wibMonth());
	const usage = createQuery(() => usageQuery(workspaceId, month));
	const invoices = createQuery(() => ({
		...invoicesQuery(workspaceId),
		enabled: admin && plan.data?.enabled === true
	}));

	const current = $derived(plan.data?.plan.plan ?? 'free');
	let choosing = $state<PlatformPlan | null>(null);
	let confirmOpen = $state(false);
	const nextMonthStart = $derived.by(() => {
		const [year, monthIndex] = wibMonth().split('-').map(Number);
		return new Date(Date.UTC(year, monthIndex, 1) - 7 * 3600_000).toISOString();
	});

	function choose(choice: PlatformPlan) {
		choosing = choice;
		confirmOpen = true;
	}

	async function confirmChange() {
		const target = choosing;
		if (!target || target.plan === 'enterprise' || target.plan === 'self_host') return;
		const updated = await changePlan(workspaceId, target.plan);
		toast.success(
			updated.pending
				? m.platform_change_scheduled({
						plan: planName(target.plan),
						date: shortDate(updated.pending.at)
					})
				: m.platform_changed({ plan: planName(updated.plan.plan) })
		);
	}

	async function keepCurrent() {
		if (current === 'enterprise' || current === 'self_host') return;
		await changePlan(workspaceId, current);
		toast.success(m.platform_kept({ plan: planName(current) }));
	}

	const confirmTitle = $derived(
		choosing ? m.platform_confirm_title({ plan: planName(choosing.plan) }) : ''
	);
	const confirmBody = $derived.by(() => {
		if (!choosing) return '';
		return isUpgrade(current, choosing.plan)
			? m.platform_confirm_upgrade({ price: priceText(choosing) })
			: m.platform_confirm_downgrade({ date: shortDate(nextMonthStart) });
	});

	const TIER_TEXT = {
		free: m.platform_tier_free,
		paid: m.platform_tier_paid
	} as const;

	const lineTotal = (lines: PlatformInvoiceLine[]) =>
		lines.reduce((sum, line) => sum + line.amount_idr, 0);

	const projectMeters = ['compute', 'database_compute', 'database_storage', 'egress'] as const;
	const section = 'grid gap-3';
</script>

<div class="grid max-w-4xl gap-8">
	<!-- The plan -->
	<section aria-labelledby="platform-plan" class={section}>
		<h2 id="platform-plan" class="text-sm font-semibold">{m.platform_plan()}</h2>
		{#if plan.isPending}
			<RowsSkeleton rows={2} columns={2} />
		{:else if plan.isError}
			<QueryError error={plan.error} retry={() => plan.refetch()} />
		{:else if plan.data && !plan.data.enabled}
			<div class="grid gap-1 card px-4 py-3 text-sm" data-testid="platform-off">
				<p class="font-medium">{m.platform_off_title()}</p>
				<p class="text-gray-11">{m.platform_off_body()}</p>
			</div>
		{:else if plan.data}
			{@const data = plan.data}
			<div class="grid gap-2 card px-4 py-3" data-testid="platform-current">
				<p class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
					<span class="text-base font-semibold">
						{m.platform_plan_named({ plan: planName(data.plan.plan) })}
					</span>
					<span class="text-sm text-gray-11">{priceText(data.plan)}</span>
				</p>
				<p class="text-xs text-gray-11">
					{m.platform_since({ date: shortDate(data.since) })} · {TIER_TEXT[data.plan.tier]()}
				</p>
				{#if data.pending}
					<div
						class="flex flex-wrap items-center gap-3 rounded-lg border border-warning-line bg-warning-subtle px-3 py-2 text-sm text-warning-text"
						role="status"
					>
						<span class="min-w-0 flex-1">
							{m.platform_pending({
								plan: planName(data.pending.plan),
								date: shortDate(data.pending.at)
							})}
						</span>
						{#if owner}
							<Button size="sm" variant="outline" onclick={keepCurrent}>
								{m.platform_keep({ plan: planName(current) })}
							</Button>
						{/if}
					</div>
				{/if}
			</div>

			{#if data.plan.plan === 'enterprise'}
				<p class="text-sm text-gray-11">{m.platform_enterprise_note()}</p>
			{:else if data.choices.length > 0}
				<ul class="grid gap-3 sm:grid-cols-3" data-testid="platform-choices">
					{#each data.choices as choice (choice.plan)}
						{@const isCurrent = choice.plan === current}
						{@const isPending = data.pending?.plan === choice.plan}
						<li
							class={cn(
								'grid content-start gap-2 card px-4 py-3',
								isCurrent && 'border-foreground'
							)}
						>
							<p class="font-semibold">{planName(choice.plan)}</p>
							<p class="text-sm">{priceText(choice)}</p>
							<p class="text-xs text-gray-11">{TIER_TEXT[choice.tier]()}</p>
							{#if choice.fee_rate > 0}
								<p class="text-xs text-gray-11">
									{m.platform_fee_rate({ rate: formatNumber(choice.fee_rate * 100) })}
								</p>
							{/if}
							<div class="mt-1">
								{#if isCurrent}
									<span class="text-xs font-medium">{m.platform_current()}</span>
								{:else if isPending}
									<span class="text-xs text-warning-text">
										{m.platform_from({ date: shortDate(data.pending?.at ?? nextMonthStart) })}
									</span>
								{:else if owner}
									<Button
										size="sm"
										variant={isUpgrade(current, choice.plan) ? 'default' : 'outline'}
										onclick={() => choose(choice)}
									>
										{isUpgrade(current, choice.plan)
											? m.platform_upgrade({ plan: planName(choice.plan) })
											: m.platform_switch({ plan: planName(choice.plan) })}
									</Button>
								{/if}
							</div>
						</li>
					{/each}
				</ul>
				{#if !owner}
					<p class="text-xs text-gray-11">{m.platform_owner_only()}</p>
				{/if}
			{/if}
		{/if}
	</section>

	<!-- What the plan allows: the tier's limits -->
	{#if plan.data}
		<section aria-labelledby="platform-limits" class={section}>
			<h2 id="platform-limits" class="text-sm font-semibold">{m.platform_limits()}</h2>
			<div class="grid gap-3 md:grid-cols-2">
				{#each limitsRows(plan.data.limits) as group (group.title)}
					<div class="card px-4 py-3">
						<h3 class="mb-2 text-xs font-medium text-gray-11">{group.title}</h3>
						<dl class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-sm">
							{#each group.rows as row (row.label)}
								<dt class="text-gray-11">{row.label}</dt>
								<dd class="text-right tabular-nums">{row.value}</dd>
							{/each}
						</dl>
					</div>
				{/each}
			</div>
		</section>
	{/if}

	<!-- Usage of a month -->
	<section aria-labelledby="platform-usage" class={section}>
		<div class="flex flex-wrap items-end gap-3">
			<div class="grid min-w-0 flex-1 gap-0.5">
				<h2 id="platform-usage" class="text-sm font-semibold">{m.platform_usage()}</h2>
				<p class="text-xs text-gray-11">
					{#if usage.data?.as_of}
						{m.platform_as_of()} <RelativeTime iso={usage.data.as_of} />.
					{/if}
					{m.platform_usage_body()}
				</p>
			</div>
			<div class="grid gap-1.5">
				<Label for="platform-month">{m.platform_month()}</Label>
				<select
					id="platform-month"
					bind:value={month}
					class="h-8 rounded-lg border border-line-strong bg-surface px-2 text-sm tabular-nums"
				>
					{#each months as option (option)}
						<option value={option}>{option}</option>
					{/each}
				</select>
			</div>
		</div>

		{#if usage.isPending}
			<RowsSkeleton rows={6} columns={4} />
		{:else if usage.isError}
			<QueryError error={usage.error} retry={() => usage.refetch()} />
		{:else if usage.data}
			{@const data = usage.data}
			{@const priced = plan.data?.enabled === true}
			<div class="overflow-x-auto card">
				<table class="w-full text-sm" data-testid="platform-meters">
					<thead class="text-left text-xs text-gray-11">
						<tr>
							<th class="px-4 py-2 font-medium">{m.platform_col_meter()}</th>
							<th class="px-4 py-2 text-right font-medium">{m.platform_col_used()}</th>
							{#if priced}
								<th class="px-4 py-2 text-right font-medium">{m.platform_col_included()}</th>
								<th class="px-4 py-2 text-right font-medium">{m.platform_col_charge()}</th>
							{/if}
						</tr>
					</thead>
					<tbody class="divide-y">
						{#each data.meters as row (row.meter)}
							<tr>
								<td class="px-4 py-2">
									<span class="block">{meterLabel(row.meter)}</span>
									<span class="block text-xs text-gray-11">{meterHint(row.meter)}</span>
								</td>
								<td class="px-4 py-2 text-right tabular-nums">
									{quantityText(row.unit, row.quantity)}
								</td>
								{#if priced}
									<td class="px-4 py-2 text-right text-gray-11 tabular-nums">
										{row.unit_price === null ? '—' : quantityText(row.unit, row.included)}
									</td>
									<td class="px-4 py-2 text-right tabular-nums">
										{row.charge_idr > 0 ? money(row.charge_idr, 'IDR') : '—'}
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			{#if priced}
				<div class="grid gap-1 card px-4 py-3 text-sm" data-testid="platform-lines">
					{#each data.lines as line, index (index)}
						<p class="flex gap-3">
							<span class="min-w-0 flex-1">{lineText(line)}</span>
							<span class="tabular-nums">{money(line.amount_idr, 'IDR')}</span>
						</p>
					{:else}
						<p class="text-gray-11">{m.platform_no_charges()}</p>
					{/each}
					<p class="mt-1 flex gap-3 border-t pt-2 font-semibold">
						<span class="min-w-0 flex-1">
							{data.estimate ? m.platform_total_so_far() : m.platform_total()}
						</span>
						<span class="tabular-nums">{money(data.total_idr, 'IDR')}</span>
					</p>
				</div>
			{/if}

			{#if data.projects.length > 0}
				<h3 class="mt-2 text-xs font-medium text-gray-11">{m.platform_by_project()}</h3>
				<div class="overflow-x-auto card">
					<table class="w-full text-sm" data-testid="platform-projects">
						<thead class="text-left text-xs text-gray-11">
							<tr>
								<th class="px-4 py-2 font-medium">{m.field_project()}</th>
								{#each projectMeters as meter (meter)}
									<th class="px-4 py-2 text-right font-medium">{meterLabel(meter)}</th>
								{/each}
							</tr>
						</thead>
						<tbody class="divide-y">
							{#each data.projects as project (project.project_id)}
								<tr>
									<td class="px-4 py-2">{project.name}</td>
									{#each projectMeters as meter (meter)}
										{@const unit = data.meters.find((r) => r.meter === meter)?.unit ?? 'gib'}
										<td class="px-4 py-2 text-right tabular-nums">
											{project.quantities[meter]
												? quantityText(unit, project.quantities[meter])
												: '—'}
										</td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		{/if}
	</section>

	<!-- The platform's invoices (admins and owners) -->
	{#if admin && plan.data?.enabled}
		<section aria-labelledby="platform-invoices" class={section}>
			<h2 id="platform-invoices" class="text-sm font-semibold">{m.platform_invoices()}</h2>
			{#if invoices.isPending}
				<RowsSkeleton rows={2} columns={4} />
			{:else if invoices.isError}
				<QueryError error={invoices.error} retry={() => invoices.refetch()} />
			{:else if (invoices.data ?? []).length === 0}
				<p class="card px-4 py-3 text-sm text-gray-11">{m.platform_no_invoices()}</p>
			{:else}
				<ul class="divide-y card" data-testid="platform-invoice-list">
					{#each invoices.data ?? [] as invoice (invoice.id)}
						<li>
							<details class="group px-4 py-2.5">
								<summary class="flex cursor-pointer flex-wrap items-center gap-3 text-sm">
									<span class="font-mono text-[13px]">{invoice.number}</span>
									<span class="text-gray-11">{invoice.month}</span>
									<span
										class={cn(
											'rounded-md px-1.5 text-xs',
											invoice.status === 'paid' && 'bg-success-subtle text-success-text',
											invoice.status === 'open' && 'bg-warning-subtle text-warning-text',
											invoice.status === 'void' && 'bg-gray-4 text-gray-11'
										)}
									>
										{invoice.status === 'paid'
											? m.platform_invoice_paid()
											: invoice.status === 'void'
												? m.platform_invoice_void()
												: m.platform_invoice_open()}
									</span>
									<span class="ml-auto tabular-nums">{money(invoice.total_idr, 'IDR')}</span>
								</summary>
								<div class="mt-2 grid gap-1 text-sm">
									{#each invoice.lines as line, index (index)}
										<p class="flex gap-3">
											<span class="min-w-0 flex-1 text-gray-11">{lineText(line)}</span>
											<span class="tabular-nums">{money(line.amount_idr, 'IDR')}</span>
										</p>
									{/each}
									{#if lineTotal(invoice.lines) !== invoice.total_idr}
										<p class="text-xs text-gray-11">{m.platform_invoice_rounded()}</p>
									{/if}
									<p class="text-xs text-gray-11">
										{m.platform_invoice_issued({ date: shortDate(invoice.issued_at) })}
										{#if invoice.void_reason}· {invoice.void_reason}{/if}
									</p>
								</div>
							</details>
						</li>
					{/each}
				</ul>
				<p class="text-xs text-gray-11">{m.platform_invoice_payment_note()}</p>
			{/if}
		</section>
	{/if}
</div>

<ConfirmDialog
	bind:open={confirmOpen}
	title={confirmTitle}
	description={confirmBody}
	confirmLabel={choosing ? m.platform_confirm({ plan: planName(choosing.plan) }) : ''}
	tone="default"
	onConfirm={confirmChange}
/>
