<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { InvitationCreated, Role } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { onClientReset } from '#lib/features/auth/session.js';
	import { m } from '#lib/paraglide/messages.js';
	import { onDestroy } from 'svelte';
	import RoleSelect from './RoleSelect.svelte';
	import { invite } from './api';
	import { roleLabel } from './roles';

	let {
		open = $bindable(false),
		workspaceId,
		roles
	}: { open?: boolean; workspaceId: string; roles: Role[] } = $props();

	let email = $state('');
	let role = $state<Role>('developer');
	/** The accept link is shown once; it is dropped when the dialog closes. */
	let created = $state<InvitationCreated | null>(null);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	function reset() {
		created = null;
		email = '';
		role = 'developer';
	}
	$effect(() => {
		if (!open) reset();
	});
	onDestroy(reset);
	onDestroy(onClientReset(reset));

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const value = email.trim();
		const errors: Record<string, string> = {};
		if (!value) errors.email = m.field_required();
		else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) errors.email = m.field_email_invalid();
		if (!form.setFields(errors)) return;
		await form.run(
			async () => {
				created = await invite(workspaceId, value, role);
				void queryClient.invalidateQueries({ queryKey: keys.invitations(workspaceId) });
			},
			{
				onError: (error) => {
					if (error.code === 'conflict' || error.code === 'email_taken') {
						form.fields = { email: m.members_already_member() };
						return true;
					}
					return false;
				}
			}
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		{#if created}
			<div class="grid gap-4">
				<Dialog.Header>
					<Dialog.Title>{m.members_invite_created_title()}</Dialog.Title>
					<Dialog.Description>
						{m.members_invite_created_body({ email: created.email, role: roleLabel(created.role) })}
					</Dialog.Description>
				</Dialog.Header>
				<SecretValue value={created.accept_url} label={m.members_accept_link()} />
				<p class="text-sm text-warning-text">{m.secret_shown_once()}</p>
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props}>{m.action_done()}</Button>
						{/snippet}
					</Dialog.Close>
				</Dialog.Footer>
			</div>
		{:else}
			<form bind:this={formEl} class="grid gap-4" onsubmit={submit} novalidate>
				<Dialog.Header>
					<Dialog.Title>{m.members_invite()}</Dialog.Title>
				</Dialog.Header>
				<FormError message={form.error} calm={form.calm} />
				<Field id="invite-email" label={m.field_email()} error={form.fields.email}>
					{#snippet children(props)}
						<Input
							{...props}
							type="email"
							bind:value={email}
							autocomplete="off"
							autocapitalize="off"
							spellcheck={false}
							oninput={() => form.clear('email')}
						/>
					{/snippet}
				</Field>
				<div class="grid gap-1.5">
					<span id="invite-role-label" class="text-sm font-medium">{m.field_role()}</span>
					<RoleSelect
						value={role}
						{roles}
						size="default"
						label={m.field_role()}
						onchange={(next) => (role = next)}
					/>
				</div>
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button variant="outline" {...props}>{m.action_cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_working() : m.members_invite_submit()}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
