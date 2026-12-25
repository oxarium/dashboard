<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { queryClient } from '#lib/api/query-client.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		RULES,
		alertKeys,
		rulesQuery,
		updateRule,
		type AlertRule,
		type AlertRuleName
	} from './api';
	import { RULE } from './labels';
	import SentTo from './SentTo.svelte';

	/**
	 * The fixed rules with the workspace's switches. Only an error spike has numbers to set: the
	 * share of failed requests and how many of them, both within five minutes.
	 */
	let { workspaceId }: { workspaceId: string } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const rules = createQuery(() => rulesQuery(workspaceId));
	const byName = $derived(new Map((rules.data ?? []).map((rule) => [rule.rule, rule])));
	const shown = $derived(RULES.filter((name) => byName.has(name)));
	const PAYMENTS: readonly AlertRuleName[] = [
		'payment_connection_error',
		'ledger_integrity_failed'
	];
	const payments = $derived(shown.filter((name) => PAYMENTS.includes(name)));
	const others = $derived(shown.filter((name) => !PAYMENTS.includes(name)));

	let busy = $state<AlertRuleName | null>(null);
	async function save(
		rule: AlertRuleName,
		change: { enabled?: boolean; thresholds?: Record<string, number> }
	): Promise<boolean> {
		busy = rule;
		try {
			const next = await updateRule(workspaceId, { rule, ...change });
			queryClient.setQueryData<AlertRule[]>(alertKeys.rules(workspaceId), next);
			return true;
		} catch (error) {
			toastFailure(error);
			return false;
		} finally {
			busy = null;
		}
	}

	// The spike's two numbers as typed; they follow the server until someone edits them.
	const spike = $derived(byName.get('error_spike'));
	const percentOf = (rate: number | undefined) => String(Math.round((rate ?? 0.05) * 1000) / 10);
	let rate = $state('');
	let least = $state('');
	$effect(() => {
		rate = percentOf(spike?.thresholds.error_rate);
		least = String(spike?.thresholds.min_errors ?? 20);
	});
	const changed = $derived(
		rate !== percentOf(spike?.thresholds.error_rate) ||
			least !== String(spike?.thresholds.min_errors ?? 20)
	);
	const rateValue = $derived(Number(rate.replace(',', '.')));
	const leastValue = $derived(Number(least));
	const valid = $derived(
		rateValue >= 0.1 &&
			rateValue <= 100 &&
			Number.isInteger(leastValue) &&
			leastValue >= 1 &&
			leastValue <= 1_000_000
	);
	async function saveSpike(event: SubmitEvent) {
		event.preventDefault();
		if (!valid) return;
		const ok = await save('error_spike', {
			thresholds: { error_rate: rateValue / 100, min_errors: leastValue }
		});
		if (ok) toast.success(m.alert_rule_saved());
	}
</script>

{#snippet list(names: AlertRuleName[])}
	<ul class="rows text-sm" data-testid="alert-rules">
		{#each names as name (name)}
			{@const rule = byName.get(name)!}
			<li class="row flex-wrap gap-y-1 py-2">
				<span id="rule-{name}" class="min-w-0 flex-1 basis-44 truncate font-medium">
					{RULE[name]()}
				</span>
				{#if name === 'error_spike'}
					{#if admin}
						<form
							onsubmit={saveSpike}
							novalidate
							class="flex flex-wrap items-center gap-2 max-sm:order-last max-sm:basis-full"
						>
							<Input
								bind:value={rate}
								inputmode="decimal"
								maxlength={5}
								autocomplete="off"
								aria-label={m.alert_spike_rate()}
								aria-invalid={valid || !changed ? undefined : true}
								class="h-8 w-16 text-right tabular-nums"
							/>
							<span class="text-gray-11">{m.alert_spike_rate_unit()}</span>
							<Input
								bind:value={least}
								inputmode="numeric"
								maxlength={7}
								autocomplete="off"
								aria-label={m.alert_spike_least()}
								aria-invalid={valid || !changed ? undefined : true}
								class="h-8 w-20 text-right tabular-nums"
							/>
							<span class="text-gray-11">{m.alert_spike_least_unit()}</span>
							{#if changed}
								<Button
									type="submit"
									variant="outline"
									size="sm"
									disabled={!valid || busy === name}
								>
									{m.action_save()}
								</Button>
							{/if}
						</form>
					{:else}
						<span class="text-gray-11 max-sm:order-last max-sm:basis-full">
							{m.alert_spike_value({
								rate: percentOf(rule.thresholds.error_rate),
								count: formatNumber(rule.thresholds.min_errors ?? 20)
							})}
						</span>
					{/if}
				{/if}
				{#if rule.locked}
					<span class="text-[13px] text-gray-11">{m.alert_rule_locked()}</span>
				{:else}
					<Switch
						checked={rule.enabled}
						disabled={!admin || busy === name}
						labelledby="rule-{name}"
						onchange={(next) => save(name, { enabled: next })}
					/>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#if rules.isPending}
	<RowsSkeleton rows={8} columns={2} />
{:else if rules.isError}
	<QueryError error={rules.error} retry={() => rules.refetch()} />
{:else}
	<!-- Those about payments stand beside the others. Only admins see where alerts are sent. -->
	<div
		class={[
			'grid items-start gap-6',
			admin || payments.length > 0 ? 'xl:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]' : 'max-w-3xl'
		]}
	>
		<Card title={m.alert_tab_rules()} flush>
			{@render list(others)}
		</Card>
		<div class="grid min-w-0 gap-6">
			{#if payments.length > 0}
				<Card title={m.nav_payments()} flush>
					{@render list(payments)}
				</Card>
			{/if}
			{#if admin}
				<SentTo {workspaceId} channels={to.alerts(shell.workspace!.slug, 'channels')} />
			{/if}
		</div>
	</div>
{/if}
