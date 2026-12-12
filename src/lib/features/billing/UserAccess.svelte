<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		BILLING_NAME,
		changeEntitlement,
		entitlementsKey,
		entitlementsQuery,
		type Entitlement
	} from './api';

	/**
	 * What this person may use in the project, and what gave it to them. An admin can grant or
	 * revoke by hand; both ask for a reason, which is what the audit log keeps.
	 */
	let { projectId, userId, email }: { projectId: string; userId: string; email: string } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const environmentId = $derived(shell.environment?.id);
	const access = createQuery(() => entitlementsQuery(projectId, userId, environmentId));

	const SOURCE: Record<Entitlement['source'], () => string> = {
		payment: m.access_source_payment,
		subscription: m.access_source_subscription,
		manual: m.access_source_manual
	};

	let open = $state(false);
	let revoking = $state<Entitlement>();
	let name = $state('');
	let until = $state('');
	let reason = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	function start(entitlement?: Entitlement) {
		revoking = entitlement;
		name = entitlement?.entitlement ?? '';
		until = '';
		reason = '';
		form.error = undefined;
		form.fields = {};
		open = true;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const why = reason.trim();
		// The last moment of the chosen day, in the admin's own time zone.
		const end = until ? new Date(`${until}T23:59:59`) : null;
		const errors: Record<string, string> = {};
		if (!revoking && !BILLING_NAME.test(name)) errors.entitlement = m.billing_product_key_invalid();
		if (end && !(end.getTime() > Date.now())) errors.expires_at = m.access_date_invalid();
		if (!why) errors.reason = m.field_required();
		if (!form.setFields(errors)) return;
		const action = revoking ? 'revoke' : 'grant';
		await form.run(async () => {
			const result = await changeEntitlement(projectId, userId, {
				entitlement: name,
				action,
				reason: why,
				...(action === 'grant' ? { expires_at: end ? end.toISOString() : null } : {}),
				...(environmentId ? { environment_id: environmentId } : {})
			});
			if (result.status === 200 && 'data' in result.data)
				queryClient.setQueryData(
					entitlementsKey(projectId, userId, environmentId),
					result.data.data
				);
			toast.success(action === 'grant' ? m.access_granted({ name }) : m.access_revoked({ name }));
			open = false;
		});
	}
</script>

<section class="card" aria-labelledby="user-access">
	<div class="flex items-center gap-3 px-5 pt-5 pb-3">
		<h2 id="user-access" class="flex-1 text-base font-semibold">{m.access_title()}</h2>
		{#if admin}
			<Button variant="outline" size="sm" onclick={() => start()}>{m.access_grant()}</Button>
		{/if}
	</div>
	{#if access.isPending}
		<div class="grid gap-3 border-t border-line px-5 py-4" aria-busy="true">
			<Skeleton class="h-6" />
		</div>
	{:else if access.isError}
		<div class="border-t border-line p-5">
			<QueryError error={access.error} retry={() => access.refetch()} />
		</div>
	{:else if access.data.length === 0}
		<p class="border-t border-line px-5 py-4 text-sm text-gray-11">{m.access_empty()}</p>
	{:else}
		<ul class="divide-y divide-line border-t border-line" aria-labelledby="user-access">
			{#each access.data as item (item.entitlement)}
				<li class="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm">
					<span class="min-w-0 flex-1 truncate font-mono text-[13px] font-medium">
						{item.entitlement}
					</span>
					<span class="text-gray-11">{SOURCE[item.source]()}</span>
					<span class="w-28 text-right text-gray-11 tabular-nums">
						{item.expires_at ? shortDate(item.expires_at) : m.access_no_end()}
					</span>
					{#if admin}
						<Button
							variant="ghost"
							size="sm"
							aria-label={m.access_revoke_named({ name: item.entitlement })}
							onclick={() => start(item)}
						>
							{m.access_revoke()}
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-sm">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title class="wrap-anywhere">
					{revoking ? m.access_revoke_title({ name, email }) : m.access_grant()}
				</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} />
			{#if !revoking}
				<Field id="access-name" label={m.access_name()} error={form.fields.entitlement}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={name}
							placeholder="pro"
							maxlength={40}
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							class="font-mono text-[13px]"
							oninput={() => form.clear('entitlement')}
						/>
					{/snippet}
				</Field>
				<Field id="access-until" label={m.access_until_optional()} error={form.fields.expires_at}>
					{#snippet children(props)}
						<Input
							{...props}
							type="date"
							bind:value={until}
							class="tabular-nums"
							oninput={() => form.clear('expires_at')}
						/>
					{/snippet}
				</Field>
			{/if}
			<Field id="access-reason" label={m.access_reason()} error={form.fields.reason}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={reason}
						maxlength={200}
						autocomplete="off"
						oninput={() => form.clear('reason')}
					/>
				{/snippet}
			</Field>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button
					type="submit"
					variant={revoking ? 'destructive' : 'default'}
					disabled={form.pending}
				>
					{form.pending ? m.state_working() : revoking ? m.access_revoke() : m.access_grant()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
