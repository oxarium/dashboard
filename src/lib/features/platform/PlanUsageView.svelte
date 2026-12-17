<script lang="ts">
	import Paged from '#lib/components/ui/table/Paged.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import ShareBar from '#lib/components/data/ShareBar.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { minorMoney, money, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import ManualPay from './ManualPay.svelte';
	import PlanFacts from './PlanFacts.svelte';
	import { CLOUD_LIMITS } from './cloud-limits.js';
	import PlanSummary from './PlanSummary.svelte';
	import { to } from '#lib/routes.js';
	import {
		changePlan,
		computeSizesQuery,
		planCheckout,
		isSelfServe,
		invoicesQuery,
		isUpgrade,
		planQuery,
		recentMonths,
		usageQuery,
		wibMonth,
		type Currency,
		type PlatformCheckout,
		type PlatformInvoiceLine,
		type PlatformPlan,
		type WorkspacePlan
	} from './api';
	import { limitsRows, lineText, meterLabel, planName, quantityText } from './text';

	let {
		workspaceId,
		part
	}: {
		workspaceId: string;
		/** `plan`: the plan, what it allows and its invoices. `usage`: the month's use. */
		part: 'plan' | 'usage';
	} = $props();

	const shell = useShell();
	const owner = $derived(shell.can('owner'));
	const admin = $derived(shell.can('admin'));

	// While something is due the page asks again: a transfer is approved by hand, at any moment.
	const plan = createQuery(() => ({
		...planQuery(workspaceId),
		refetchInterval: (query: { state: { data?: WorkspacePlan } }) =>
			query.state.data?.due ? 5_000 : false
	}));
	// Every platform amount is in the workspace's currency (IDR where there is none).
	const paysIn = $derived<Currency>(plan.data?.currency ?? 'IDR');
	const months = recentMonths(12);
	let month = $state(wibMonth());
	const usage = createQuery(() => ({
		...usageQuery(workspaceId, month),
		enabled: part === 'usage'
	}));
	// The plan's allowance is this month's, whichever month the table below shows.
	const thisMonth = createQuery(() => ({
		...usageQuery(workspaceId, wibMonth()),
		enabled: part === 'usage'
	}));
	// The usage page arrives whole: one placeholder until the plan and both months are in, so the
	// plan card never lands above a table already on screen. Once shown it stays (a month switch
	// keeps its own placeholder in the table).
	const usageSettled = $derived(
		![plan, usage, thisMonth].map((query) => query.isLoading).includes(true)
	);
	let usageShown = $state(false);
	$effect.pre(() => {
		if (usageSettled) usageShown = true;
	});
	const monthNote = $derived([usage.data?.month ?? month, m.platform_usage_body()].join(' · '));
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
	// The size the plan includes, by the server's numbers: the limits below say the same as the
	// plan's card.
	const sizes = createQuery(() => computeSizesQuery());
	const includedSize = $derived.by(() => {
		const limits = CLOUD_LIMITS[current];
		const size = limits && sizes.data?.data.find((s) => s.name === limits.size);
		return size ? { ...size, fixed: !limits.selectable } : undefined;
	});
	// A paid plan is paid before the period it covers: a change downwards waits for its end.
	const periodEnd = $derived(plan.data?.period_end ?? null);
	const due = $derived(plan.data?.due ?? null);
	// A bank transfer checked by hand is drawn on this page; a provider's page is a link.
	const dueCheckout = $derived((due?.checkout ?? null) as PlatformCheckout | null);
	let paying = $state(false);

	/** The checkout of what is due: the open one, or a new one when there is none. */
	async function pay() {
		paying = true;
		try {
			const checkout = due?.checkout ?? (await planCheckout(workspaceId));
			location.assign(checkout.checkout_url);
		} finally {
			paying = false;
		}
	}

	function choose(choice: PlatformPlan) {
		choosing = choice;
		confirmOpen = true;
	}

	async function confirmChange() {
		const target = choosing;
		if (!target || !isSelfServe(target.plan)) return;
		const updated = await changePlan(workspaceId, target.plan);
		// An upgrade is paid first: what is due shows on the page, with its way to pay.
		if (updated.due?.purpose === 'upgrade') return;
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
		if (!isSelfServe(current)) return;
		await changePlan(workspaceId, current);
		toast.success(m.platform_kept({ plan: planName(current) }));
	}

	const confirmTitle = $derived(
		choosing ? m.platform_confirm_title({ plan: planName(choosing.plan) }) : ''
	);
	const confirmBody = $derived.by(() => {
		if (!choosing) return '';
		const name = planName(choosing.plan);
		if (isUpgrade(current, choosing.plan))
			return periodEnd
				? m.platform_confirm_upgrade_prepaid({ plan: name })
				: m.platform_confirm_upgrade_first({
						plan: name,
						price: minorMoney(choosing.prices[paysIn], paysIn)
					});
		return m.platform_confirm_downgrade_period({
			plan: name,
			date: shortDate(periodEnd ?? nextMonthStart)
		});
	});

	/**
	 * A line's amount in minor units: of the invoice's currency on a prepaid invoice (`amount`),
	 * in Rupiah on a monthly one (`amount_idr`).
	 */
	const lineAmount = (line: PlatformInvoiceLine) => line.amount ?? line.amount_idr ?? 0;
	const lineMoney = (line: PlatformInvoiceLine, currency: string) =>
		minorMoney(lineAmount(line), line.amount === undefined ? 'IDR' : currency);
	const lineTotal = (lines: PlatformInvoiceLine[]) =>
		lines.reduce((sum, line) => sum + lineAmount(line), 0);

	const projectMeters = ['compute', 'database_compute', 'database_storage', 'egress'] as const;
	// One card per concern: the plan and the invoices in the main column, what the plan allows
	// beside them; on its own page, the usage.
</script>

{#if part === 'plan'}
	<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
		<div class="grid min-w-0 gap-6">
			<!-- The plan -->
			<Card title={m.platform_plan()} flush>
				{#snippet actions()}
					{#if plan.data?.status === 'grace'}
						<StatePill tone="waiting">{m.platform_status_grace()}</StatePill>
					{:else if plan.data?.status === 'suspended'}
						<StatePill tone="broken">{m.platform_status_suspended()}</StatePill>
					{/if}
				{/snippet}
				{#if plan.isPending}
					<div class="p-5"><RowsSkeleton rows={2} columns={2} /></div>
				{:else if plan.isError}
					<div class="p-5"><QueryError error={plan.error} retry={() => plan.refetch()} /></div>
				{:else if plan.data && !plan.data.enabled}
					<div class="grid gap-1 p-5 text-sm" data-testid="platform-off">
						<p class="font-medium">{m.platform_off_title()}</p>
						<p class="text-gray-11">{m.platform_off_body()}</p>
					</div>
				{:else if plan.data}
					{@const data = plan.data}
					<div data-testid="platform-current">
						<!-- What must be paid now, or what changes later: the card's first rows. -->
						{#if data.due && data.due.purpose !== 'creation'}
							<!-- What must be paid now: the next period, or the difference of an upgrade. -->
							<div
								class="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-warning-subtle px-5 py-2 text-sm"
								role="status"
								data-testid="platform-due"
								data-purpose={data.due.purpose}
							>
								<span class="min-w-0 flex-1">
									{data.due.purpose === 'upgrade' && data.due.plan
										? m.platform_upgrade_due({
												plan: planName(data.due.plan),
												amount: minorMoney(data.due.amount, data.due.currency)
											})
										: data.due.purpose === 'add_on'
											? m.platform_addon_due({
													amount: minorMoney(data.due.amount, data.due.currency)
												})
											: m.platform_renewal_due({
													amount: minorMoney(data.due.amount, data.due.currency)
												})}
								</span>
								{#if owner && !dueCheckout?.manual}
									{#if data.due.checkout}
										<Button size="sm" href={data.due.checkout.checkout_url} rel="external">
											{data.due.purpose === 'renewal'
												? m.platform_pay_renewal()
												: m.workspace_pay_now()}
										</Button>
									{:else}
										<Button size="sm" disabled={paying} onclick={pay}>
											{data.due.purpose === 'renewal'
												? m.platform_pay_renewal()
												: m.workspace_pay_now()}
										</Button>
									{/if}
								{/if}
							</div>
						{/if}
						{#if data.pending}
							<div
								class="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-warning-subtle px-5 py-2 text-sm"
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
						{#if data.period_end || data.credit !== undefined}
							<p
								class="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-1 border-b border-line px-5 py-2 text-[13px] text-gray-11"
							>
								{#if data.period_end}
									<span data-testid="platform-paid-until">
										{m.platform_paid_until({ date: shortDate(data.period_end) })}
									</span>
								{/if}
								{#if data.credit !== undefined}
									<span>{m.platform_credit({ amount: minorMoney(data.credit, paysIn) })}</span>
								{/if}
							</p>
						{/if}
					</div>

					{#if data.plan.plan === 'enterprise'}
						<p class="p-5 text-sm text-gray-11">{m.platform_enterprise_note()}</p>
					{:else if data.choices.length > 0}
						<div class="grid gap-3 p-5">
							<ul class="grid gap-3 sm:grid-cols-2" data-testid="platform-choices">
								{#each data.choices as choice (choice.plan)}
									{@const isCurrent = choice.plan === current}
									{@const isPending = data.pending?.plan === choice.plan}
									{@const isDue = data.due?.purpose === 'upgrade' && data.due.plan === choice.plan}
									<li
										class={cn(
											'grid content-start gap-4 rounded-lg border p-4',
											isCurrent ? 'border-accent-9 bg-accent-subtle' : 'border-line'
										)}
										data-plan={choice.plan}
										data-current={isCurrent}
									>
										<p class="flex items-center justify-between gap-3">
											<span class="font-semibold">{planName(choice.plan)}</span>
											{#if isCurrent}
												<span class="text-xs font-medium text-accent-text">
													{m.platform_current()}
												</span>
											{/if}
										</p>
										<PlanFacts plan={choice} currency={paysIn} />
										{#if isPending}
											<span class="text-xs text-warning-text">
												{m.platform_from({ date: shortDate(data.pending?.at ?? nextMonthStart) })}
											</span>
										{:else if isDue}
											<span class="text-xs text-warning-text">{m.platform_upgrade_waiting()}</span>
										{:else if owner && !isCurrent}
											<div>
												<Button
													size="sm"
													variant={isUpgrade(current, choice.plan) ? 'default' : 'outline'}
													onclick={() => choose(choice)}
												>
													{isUpgrade(current, choice.plan)
														? m.platform_upgrade({ plan: planName(choice.plan) })
														: m.platform_switch({ plan: planName(choice.plan) })}
												</Button>
											</div>
										{/if}
									</li>
								{/each}
							</ul>
							{#if !owner}
								<p class="text-xs text-gray-11">{m.platform_owner_only()}</p>
							{/if}
						</div>
					{/if}
				{/if}
			</Card>

			<!-- A transfer that is due, with its proof (owners): two cards of their own. -->
			{#if owner && due && due.purpose !== 'creation' && dueCheckout?.manual}
				<ManualPay {workspaceId} checkout={dueCheckout} manual={dueCheckout.manual} />
			{/if}

			<!-- The platform's invoices (admins and owners) -->
			{#if admin && plan.data?.enabled}
				<Card title={m.platform_invoices()} flush>
					{#if invoices.isPending}
						<div class="p-5"><RowsSkeleton rows={2} columns={4} /></div>
					{:else if invoices.isError}
						<div class="p-5">
							<QueryError error={invoices.error} retry={() => invoices.refetch()} />
						</div>
					{:else if (invoices.data ?? []).length === 0}
						<p class="flex min-h-11 items-center px-5 py-2 text-sm text-gray-11">
							{m.platform_no_invoices()}
						</p>
					{:else}
						<ul class="rows" data-testid="platform-invoice-list">
							{#each invoices.data ?? [] as invoice (invoice.id)}
								<li class="row">
									<details class="group w-full py-3">
										<summary class="flex cursor-pointer flex-wrap items-center gap-3 text-sm">
											<span class="font-mono text-[13px]">{invoice.number}</span>
											<span class="text-gray-11">{invoice.month}</span>
											{#if invoice.status === 'void'}
												<span class="text-[13px] text-gray-11">{m.platform_invoice_void()}</span>
											{:else}
												<StatePill tone={invoice.status === 'paid' ? 'ok' : 'waiting'}>
													{invoice.status === 'paid'
														? m.platform_invoice_paid()
														: m.platform_invoice_open()}
												</StatePill>
											{/if}
											<span class="ml-auto tabular-nums" data-testid="invoice-total">
												{minorMoney(invoice.total, invoice.currency)}
											</span>
										</summary>
										<div class="mt-2 grid gap-1 text-sm">
											{#each invoice.lines as line, index (index)}
												<p class="flex gap-3">
													<span class="min-w-0 flex-1 text-gray-11">{lineText(line)}</span>
													<span class="tabular-nums">{lineMoney(line, invoice.currency)}</span>
												</p>
											{/each}
											{#if lineTotal(invoice.lines) !== invoice.total}
												<p class="text-xs text-gray-11">{m.platform_invoice_rounded()}</p>
											{/if}
											<p class="text-xs text-gray-11">
												{m.platform_invoice_issued({ date: shortDate(invoice.issued_at) })}
												{#if invoice.void_reason}<span class="ml-2">
														{invoice.void_reason}
													</span>{/if}
											</p>
										</div>
									</details>
								</li>
							{/each}
						</ul>
						<p class="border-t border-line px-5 py-3 text-[13px] text-gray-11">
							{m.platform_invoice_payment_note()}
						</p>
					{/if}
				</Card>
			{/if}
		</div>
		<div class="grid min-w-0 gap-6">
			<!-- What the plan allows: the tier's limits -->
			{#if plan.data}
				<Card title={m.platform_limits()}>
					<div class="grid gap-6">
						{#each limitsRows(plan.data.limits, includedSize) as group (group.title)}
							<div>
								<h3 class="mb-2 text-xs font-medium text-gray-11">{group.title}</h3>
								<dl class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-2 text-sm">
									{#each group.rows as row (row.label)}
										<dt class="text-gray-11">{row.label}</dt>
										<dd class="text-right tabular-nums">{row.value}</dd>
									{/each}
								</dl>
							</div>
						{/each}
					</div>
				</Card>
			{/if}
		</div>
	</div>
{:else}
	<div class="grid grid-cols-[minmax(0,1fr)] gap-6">
		<!-- Usage: the plan and this month's use of it, then the month by meter and by project. -->
		{#if !usageShown}
			<div class="grid gap-4" aria-busy="true">
				<Skeleton class="h-44 rounded-lg" />
				<Skeleton class="h-96 rounded-lg" />
			</div>
		{:else}
			{#if plan.data?.enabled}
				<PlanSummary
					plan={plan.data}
					usage={thisMonth.data}
					resets={nextMonthStart}
					href={to.workspacePlan(shell.workspace?.slug ?? '')}
				/>
			{/if}
			<Card title={m.usage_by_meter()} note={monthNote} flush>
				{#snippet actions()}
					<Label for="platform-month" class="sr-only">{m.platform_month()}</Label>
					<select
						id="platform-month"
						bind:value={month}
						class="h-8 rounded-lg border border-line-strong bg-surface px-2 text-sm tabular-nums"
					>
						{#each months as option (option)}
							<option value={option}>{option}</option>
						{/each}
					</select>
				{/snippet}
				{#if usage.isPending}
					<div class="p-5"><RowsSkeleton rows={6} columns={4} /></div>
				{:else if usage.isError}
					<div class="p-5"><QueryError error={usage.error} retry={() => usage.refetch()} /></div>
				{:else if usage.data}
					{@const data = usage.data}
					{@const priced = plan.data?.enabled === true}
					<div class="overflow-x-auto">
						<Paged>
							<table class="data" data-testid="platform-meters">
								<thead>
									<tr>
										<th>{m.platform_col_meter()}</th>
										{#if priced}<th>{m.usage_of_included()}</th>{/if}
										<th class="num">{m.platform_col_used()}</th>
										{#if priced}
											<th class="num">{m.platform_col_included()}</th>
											<th class="num">{m.platform_col_charge()}</th>
										{/if}
									</tr>
								</thead>
								<tbody>
									{#each data.meters as row (row.meter)}
										<tr>
											<td>
												<span class="block">{meterLabel(row.meter)}</span>
												<span class="block font-mono text-xs text-gray-11">{row.meter}</span>
											</td>
											{#if priced}
												<td class="w-56">
													{#if row.included > 0}
														<ShareBar share={row.quantity / row.included} />
													{/if}
												</td>
											{/if}
											<td class="num">{quantityText(row.unit, row.quantity)}</td>
											{#if priced}
												<td class="num text-gray-11">
													{row.unit_price === null ? '—' : quantityText(row.unit, row.included)}
												</td>
												<td class="num">
													{row.charge_idr > 0 ? money(row.charge_idr, 'IDR') : '—'}
												</td>
											{/if}
										</tr>
									{/each}
								</tbody>
							</table>
						</Paged>
					</div>

					{#if priced}
						<div
							class="grid gap-1 border-t border-line px-5 py-4 text-sm"
							data-testid="platform-lines"
						>
							{#each data.lines as line, index (index)}
								<p class="flex gap-3">
									<span class="min-w-0 flex-1">{lineText(line)}</span>
									<span class="tabular-nums">{money(line.amount_idr ?? 0, 'IDR')}</span>
								</p>
							{:else}
								<p class="text-gray-11">{m.platform_no_charges()}</p>
							{/each}
							<p class="mt-1 flex gap-3 border-t border-line pt-2 font-semibold">
								<span class="min-w-0 flex-1">
									{m.platform_above_included()}
								</span>
								<span class="tabular-nums">{money(data.total_idr, 'IDR')}</span>
							</p>
						</div>
					{/if}
				{/if}
			</Card>

			{#if usage.data && usage.data.projects.length > 0}
				{@const data = usage.data}
				{@const total = data.projects.reduce((sum, p) => sum + (p.quantities.compute ?? 0), 0)}
				<Card title={m.platform_by_project()} note={data.month} flush>
					<div class="overflow-x-auto">
						<Paged>
							<table class="data" data-testid="platform-projects">
								<thead>
									<tr>
										<th>{m.field_project()}</th>
										{#if total > 0}<th>{m.usage_share()}</th>{/if}
										{#each projectMeters as meter (meter)}
											<th class="num">{meterLabel(meter)}</th>
										{/each}
									</tr>
								</thead>
								<tbody>
									{#each data.projects as project (project.project_id)}
										<tr>
											<td>
												<span class="flex min-w-0 items-center gap-3">
													<Monogram
														name={project.name}
														seed={project.project_id}
														class="size-8 rounded-lg text-[13px]"
													/>
													<span class="truncate font-medium">{project.name}</span>
												</span>
											</td>
											{#if total > 0}
												<td class="w-56">
													<ShareBar share={(project.quantities.compute ?? 0) / total} />
												</td>
											{/if}
											{#each projectMeters as meter (meter)}
												{@const unit = data.meters.find((r) => r.meter === meter)?.unit ?? 'gib'}
												<td class="num">
													{project.quantities[meter]
														? quantityText(unit, project.quantities[meter])
														: '—'}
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
{/if}

<ConfirmDialog
	bind:open={confirmOpen}
	title={confirmTitle}
	description={confirmBody}
	confirmLabel={choosing ? m.platform_confirm({ plan: planName(choosing.plan) }) : ''}
	tone="default"
	onConfirm={confirmChange}
/>
