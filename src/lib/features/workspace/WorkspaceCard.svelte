<script lang="ts">
	import type { Workspace } from '#lib/api/types.js';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { planQuery } from '#lib/features/platform/api.js';
	import PlanPill from '#lib/features/platform/PlanPill.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { summaryQuery, workspaceStatus } from '#lib/features/workspace/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';

	/**
	 * A workspace in the list of yours: its name, the plan it is on and how many projects it
	 * holds. One that still waits for its first payment says so and offers to pay; opening it
	 * leads to the same payment.
	 */
	let { workspace }: { workspace: Workspace } = $props();
	const shell = useShell();

	const waiting = $derived(workspaceStatus(workspace) === 'pending_payment');
	// Plans are the hosted cloud's: a self-hosted install has none.
	const plan = createQuery(() => ({ ...planQuery(workspace.id), enabled: shell.cloud }));
	const summary = createQuery(() => ({ ...summaryQuery(workspace.id), enabled: !waiting }));
	const projects = $derived(summary.data?.projects);
	const checkout = $derived(plan.data?.due?.checkout?.checkout_url);
</script>

<li
	class="relative flex min-h-20 items-center gap-3 rounded-lg border border-line bg-sheet p-4 focus-within:ring-2 focus-within:ring-ring hover:border-line-strong"
	data-testid="workspace-card"
	data-status={workspaceStatus(workspace)}
>
	<Monogram name={workspace.name} class="size-10 text-base" />
	<div class="grid min-w-0 gap-0.5">
		<a
			href={to.workspace(workspace.slug)}
			class="truncate font-medium outline-none after:absolute after:inset-0 after:rounded-lg"
		>
			{workspace.name}
		</a>
		<p class="flex flex-wrap items-center gap-x-2 text-sm text-gray-11">
			{#if plan.data}<PlanPill plan={plan.data.plan.plan} />{/if}
			{#if waiting}
				<span class="flex items-center gap-1.5 font-medium text-warning-text">
					<span class="dot text-amber" aria-hidden="true"></span>
					{m.workspace_waiting_payment()}
				</span>
			{:else if projects !== undefined}
				<span>
					{projects === 1
						? m.workspace_projects_one()
						: m.workspace_projects_many({ count: projects })}
				</span>
			{/if}
		</p>
	</div>
	{#if waiting}
		<!-- Above the card's own link: straight to the checkout when one is open. -->
		<Button
			href={checkout ?? to.workspace(workspace.slug)}
			rel={checkout ? 'external' : undefined}
			size="sm"
			class="relative z-10 ml-auto"
		>
			{m.workspace_pay()}
		</Button>
	{/if}
</li>
