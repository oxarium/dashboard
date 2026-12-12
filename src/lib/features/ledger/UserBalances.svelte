<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQueries, createQuery } from '@tanstack/svelte-query';
	import AdjustDialog from './AdjustDialog.svelte';
	import { ledgersQuery, userBalanceQuery, type Ledger } from './api';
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
	const balances = createQueries(() => ({
		queries: usable.map((ledger) => userBalanceQuery(ws.id, ledger.name, userId))
	}));

	let adjusting = $state<{ ledger: Ledger; balance: number }>();
	let adjustOpen = $state(false);
</script>

{#if usable.length > 0}
	<section class="card" aria-labelledby="user-balances">
		<h2 id="user-balances" class="px-5 pt-5 pb-3 text-base font-semibold">{m.user_balances()}</h2>
		<ul class="divide-y divide-line border-t border-line" aria-labelledby="user-balances">
			{#each usable as ledger, index (ledger.name)}
				{@const balance = balances[index]}
				<li class="flex items-center gap-4 px-5 py-2.5 text-sm">
					<a
						href={to.ledger(ws.slug, ledger.name)}
						class="min-w-0 flex-1 truncate rounded font-mono text-[13px] font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					>
						{ledger.name}
					</a>
					<span class="tabular-nums" aria-busy={balance?.isPending}>
						{balance?.isSuccess ? ledgerAmount(balance.data?.balance ?? 0, ledger) : '…'}
					</span>
					{#if admin}
						<Button
							variant="ghost"
							size="sm"
							disabled={!balance?.isSuccess}
							aria-label="{m.ledger_adjust()} {ledger.name}"
							onclick={() => {
								adjusting = { ledger, balance: balance?.data?.balance ?? 0 };
								adjustOpen = true;
							}}
						>
							{m.ledger_adjust()}
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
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
