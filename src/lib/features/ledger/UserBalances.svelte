<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { createQuery } from '@tanstack/svelte-query';
	import AdjustDialog from './AdjustDialog.svelte';
	import { ledgersQuery, userBalancesQuery, type Ledger } from './api';
	import { ledgerAmount } from './units';

	/**
	 * One person's balance in every ledger this project can use. This is also where a first
	 * credit is given: someone without an account in a ledger is not in its list of balances.
	 */
	let { projectId, userId, email }: { projectId: string; userId: string; email: string } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const admin = $derived(shell.can('admin'));
	const ledgers = createQuery(() => ledgersQuery(ws.id));
	const usable = $derived(
		(ledgers.data ?? []).filter((l) => l.scope === 'workspace' || l.project_id === projectId)
	);
	const balances = createQuery(() => ({
		...userBalancesQuery(ws.id, userId),
		enabled: usable.length > 0
	}));

	let adjusting = $state<{ ledger: Ledger; balance: number }>();
	let adjustOpen = $state(false);
</script>

{#if usable.length > 0}
	<section class="card" aria-labelledby="user-balances">
		<h2 id="user-balances" class="px-5 pt-5 pb-3 text-base font-semibold">{m.user_balances()}</h2>
		{#if balances.isError}
			<div class="border-t border-line p-5">
				<QueryError error={balances.error} retry={() => balances.refetch()} />
			</div>
		{:else}
			<ul class="divide-y divide-line border-t border-line" aria-labelledby="user-balances">
				{#each usable as ledger (ledger.name)}
					{@const balance = balances.data?.get(ledger.name) ?? 0}
					<li class="flex items-center gap-4 px-5 py-2.5 text-sm">
						<a
							href={to.ledger(ws.slug, ledger.name)}
							class="min-w-0 flex-1 truncate rounded font-mono text-[13px] font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						>
							{ledger.name}
						</a>
						<span class="tabular-nums" aria-busy={balances.isPending}>
							{balances.isSuccess ? ledgerAmount(balance, ledger) : '…'}
						</span>
						{#if admin}
							<Button
								variant="ghost"
								size="sm"
								disabled={!balances.isSuccess}
								aria-label="{m.ledger_adjust()} {ledger.name}"
								onclick={() => {
									adjusting = { ledger, balance };
									adjustOpen = true;
								}}
							>
								{m.ledger_adjust()}
							</Button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
	{#if adjusting}
		<AdjustDialog
			bind:open={adjustOpen}
			workspaceId={ws.id}
			ledger={adjusting.ledger}
			account={{ user_id: userId, email, balance: adjusting.balance }}
		/>
	{/if}
{/if}
