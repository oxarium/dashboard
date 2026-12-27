<script lang="ts">
	import { goto } from '$app/navigation';
	import { hasCode } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Operator } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { grantOperator, operatorsQuery, revokeOperator } from '#lib/features/fleet/api.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	const shell = useShell();
	const operators = createQuery(() => operatorsQuery());
	const list = $derived(operators.data ?? []);
	const last = $derived(list.length <= 1);

	let email = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	async function grant(event: SubmitEvent) {
		event.preventDefault();
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
			form.setFields({ email: m.field_email_invalid() });
			return;
		}
		await form.run(
			async () => {
				const operator = await grantOperator(email.trim());
				queryClient.setQueryData<Operator[]>(keys.operators, (current) => [
					...(current ?? []).filter((o) => o.account_id !== operator.account_id),
					operator
				]);
				toast.success(m.operator_granted({ name: operator.name }));
				email = '';
			},
			{
				onError(error) {
					// Unknown email (`404 not_found`) and already an operator (`409 conflict`)
					// belong next to the field.
					if (hasCode(error, 'not_found')) form.fields = { email: m.operator_no_account() };
					else if (hasCode(error, 'conflict')) form.fields = { email: m.operator_already() };
					else return false;
					return true;
				}
			}
		);
	}

	let revoking = $state<Operator | null>(null);
	let revokeOpen = $state(false);
	async function revoke() {
		const operator = revoking;
		if (!operator) return;
		await revokeOperator(operator.account_id);
		queryClient.setQueryData<Operator[]>(keys.operators, (current) =>
			current?.filter((o) => o.account_id !== operator.account_id)
		);
		toast.success(m.operator_revoked({ name: operator.name }));
		if (operator.account_id === shell.account.id) {
			// No longer an operator: the Servers area is gone for this account.
			await queryClient.invalidateQueries({ queryKey: keys.me });
			await goto(to.home(), { replace: true });
		}
	}
</script>

{#snippet secondStep(on: boolean)}
	<StatusBadge
		view={on ? { label: m.mfa_on(), tone: 'success' } : { label: m.mfa_off(), tone: 'warning' }}
	/>
{/snippet}

<PageHeader title={m.nav_operators()} />

<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
	<div class="grid min-w-0 gap-6">
		{#if operators.isError && !operators.data}
			<QueryError error={operators.error} retry={() => operators.refetch()} />
		{:else}
			<Card
				title={m.nav_operators()}
				count={operators.data ? formatNumber(list.length) : undefined}
				flush
			>
				{#if operators.isPending}
					<div class="px-5"><RowsSkeleton rows={2} columns={4} /></div>
				{:else}
					<Table.Root class={IN_CARD}>
						<Table.Header>
							<Table.Row class="hover:bg-transparent">
								<Table.Head>{m.field_name()}</Table.Head>
								<Table.Head class="hidden md:table-cell">{m.field_email()}</Table.Head>
								<Table.Head class="hidden sm:table-cell">{m.mfa_title()}</Table.Head>
								<Table.Head class="hidden text-right sm:table-cell">
									{m.operator_since()}
								</Table.Head>
								<Table.Head class="w-24">
									<span class="sr-only">{m.field_actions()}</span>
								</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each list as operator (operator.account_id)}
								<Table.Row>
									<Table.Cell>
										<span class="font-medium">{operator.name}</span>
										{#if operator.account_id === shell.account.id}
											<span class="ml-1 text-sm text-gray-11">{m.members_you()}</span>
										{/if}
										<span class="block pt-0.5 sm:hidden">
											{@render secondStep(operator.mfa_enabled)}
										</span>
									</Table.Cell>
									<Table.Cell class="hidden text-gray-11 md:table-cell">
										<span class="block max-w-56 truncate" data-tooltip={operator.email}>
											{operator.email}
										</span>
									</Table.Cell>
									<Table.Cell class="hidden sm:table-cell">
										{@render secondStep(operator.mfa_enabled)}
									</Table.Cell>
									<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
										<RelativeTime iso={operator.granted_at} />
									</Table.Cell>
									<Table.Cell class="text-right">
										<Button
											variant="ghost"
											size="sm"
											class="text-danger-text"
											disabled={last}
											aria-describedby={last ? 'last-operator' : undefined}
											onclick={() => {
												revoking = operator;
												revokeOpen = true;
											}}
										>
											{m.action_revoke()}<span class="sr-only"> {operator.name}</span>
										</Button>
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
					{#if last}
						<p
							id="last-operator"
							class="flex min-h-11 items-center border-t border-line px-5 py-2 text-sm text-gray-11"
						>
							{m.error_last_operator()}
						</p>
					{/if}
				{/if}
			</Card>
		{/if}
	</div>

	<div class="grid min-w-0 gap-6">
		<Card title={m.operator_new_card()}>
			<form bind:this={formEl} onsubmit={grant} novalidate class="grid gap-4">
				<FormError message={form.error} calm={form.calm} />
				<Field id="operator-email" label={m.field_email()} error={form.fields.email}>
					{#snippet children(props)}
						<Input
							{...props}
							type="email"
							bind:value={email}
							autocomplete="off"
							autocapitalize="off"
							spellcheck={false}
							maxlength={254}
							placeholder="nama@contoh.id"
							oninput={() => form.clear('email')}
						/>
					{/snippet}
				</Field>
				<div>
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_working() : m.operator_grant()}
					</Button>
				</div>
			</form>
		</Card>
	</div>
</div>

<ConfirmDialog
	bind:open={revokeOpen}
	title={m.operator_revoke_title({ name: revoking?.name ?? '' })}
	description={revoking?.account_id === shell.account.id
		? m.operator_revoke_self()
		: m.operator_revoke_body()}
	confirmLabel={m.action_revoke()}
	onConfirm={revoke}
/>
