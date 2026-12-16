<script lang="ts">
	import { goto } from '$app/navigation';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { MeResponse, Workspace } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import CurrencyPicker from '#lib/features/platform/CurrencyPicker.svelte';
	import PlanCards from '#lib/features/platform/PlanCards.svelte';
	import {
		plansQuery,
		proposedCurrency,
		type Currency,
		type PlatformPlanName
	} from '#lib/features/platform/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { createWorkspace, createWorkspaceOnPlan } from '#lib/features/workspace/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';

	/**
	 * A new workspace: its name and, where the server has plans, the plan it starts on and the
	 * currency it pays in (proposed from where the browser is: Rupiah in Indonesia, US dollars
	 * elsewhere). A paid plan is paid first, so its button leads to the payment and says so.
	 */
	const shell = useShell();
	// Plans are the hosted cloud's: a self-hosted install has none, so nothing is asked.
	const plans = createQuery(() => ({ ...plansQuery(), enabled: shell.cloud }));
	const choices = $derived(plans.data?.enabled ? plans.data.data : []);

	let name = $state('');
	let plan = $state<PlatformPlanName | undefined>();
	// The first plan (the free one) is chosen until the person picks another.
	$effect(() => {
		plan ??= choices[0]?.plan;
	});
	let currency = $state<Currency>(proposedCurrency());
	const paid = $derived(
		(choices.find((choice) => choice.plan === plan)?.prices[currency] ?? 0) > 0
	);

	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!form.setFields(name.trim() ? {} : { name: m.field_required() })) return;
		await form.run(async () => {
			const workspace = (
				plan
					? await createWorkspaceOnPlan(name.trim(), plan, currency)
					: await createWorkspace(name.trim())
			) as Workspace;
			queryClient.setQueryData<MeResponse>(keys.me, (me) =>
				me ? { ...me, workspaces: [...me.workspaces, workspace] } : me
			);
			// A workspace that waits for its payment opens on the payment.
			await goto(to.workspace(workspace.slug));
		});
	}
</script>

<PageHeader
	title={m.workspaces_new()}
	back={shell.workspaces.length > 0
		? { href: to.workspaces(), label: m.switcher_workspaces() }
		: undefined}
/>

{#if shell.cloud && plans.isPending}
	<RowsSkeleton rows={4} />
{:else if shell.cloud && plans.isError}
	<QueryError error={plans.error} retry={() => plans.refetch()} />
{:else}
	<form bind:this={formEl} class="grid max-w-3xl gap-4" onsubmit={submit} novalidate>
		<FormError message={form.error} calm={form.calm} />
		<Card title={m.switcher_workspace()}>
			<Field id="workspace-name" label={m.field_name()} error={form.fields.name}>
				{#snippet children(props)}
					<Input
						{...props}
						name="name"
						maxlength={64}
						autocomplete="organization"
						class="max-w-sm"
						required
						bind:value={name}
						oninput={() => form.clear('name')}
					/>
				{/snippet}
			</Field>
		</Card>
		{#if choices.length > 0}
			<Card title={m.workspace_new_plan()}>
				{#snippet actions()}
					<CurrencyPicker bind:value={currency} />
				{/snippet}
				<PlanCards plans={choices} {currency} bind:value={plan} />
				{#if form.fields.plan}
					<p class="mt-3 text-sm text-danger-text">{form.fields.plan}</p>
				{/if}
			</Card>
		{/if}
		<div class="flex justify-end">
			<Button type="submit" disabled={form.pending}>
				{form.pending
					? m.state_working()
					: paid
						? m.workspace_new_continue_payment()
						: m.workspace_create_submit()}
			</Button>
		</div>
	</form>
{/if}
