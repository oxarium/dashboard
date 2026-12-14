<script lang="ts">
	import { goto } from '$app/navigation';
	import { hasCode } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import AuthFrame from '#lib/components/common/AuthFrame.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { acceptInvitation, invitationQuery } from '#lib/features/auth/api.js';
	import { signOut } from '#lib/features/auth/session.js';
	import { roleLabel } from '#lib/features/members/roles.js';
	import { meQuery } from '#lib/features/workspace/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();

	const invitation = createQuery(() => invitationQuery(params.token));
	const me = createQuery(() => ({ ...meQuery(), retry: false }));
	const signedInAs = $derived(me.data?.account.email ?? null);
	const preview = $derived(invitation.data);
	const notFound = $derived(hasCode(invitation.error, 'not_found'));

	let name = $state('');
	let password = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	async function accept(event?: SubmitEvent) {
		event?.preventDefault();
		if (preview && !preview.account_exists) {
			const errors: Record<string, string> = {};
			if (!name.trim()) errors.name = m.field_required();
			if (password.length < 10) errors.password = m.field_password_too_short();
			if (!form.setFields(errors)) return;
		}
		await form.run(async () => {
			const workspace = await acceptInvitation(
				params.token,
				preview?.account_exists ? undefined : { name: name.trim(), password }
			);
			password = '';
			queryClient.removeQueries({ queryKey: keys.invitationPreview(params.token) });
			await queryClient.resetQueries({ queryKey: keys.me });
			await goto(to.workspace(workspace.slug), { replace: true });
		});
	}
</script>

<AuthFrame
	title={preview ? m.invite_title({ workspace: preview.workspace_name }) : m.invite_title_generic()}
>
	{#if invitation.isPending || (preview?.account_exists && me.isPending)}
		<div class="grid gap-3" aria-busy="true">
			<Skeleton class="h-4 w-48" />
			<Skeleton class="h-8 w-full" />
		</div>
	{:else if notFound}
		<p>{m.invite_not_found()}</p>
	{:else if invitation.isError}
		<QueryError error={invitation.error} retry={() => invitation.refetch()} />
	{:else if preview}
		<dl class="mb-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
			<dt class="text-gray-11">{m.field_email()}</dt>
			<dd class="truncate">{preview.email}</dd>
			<dt class="text-gray-11">{m.field_role()}</dt>
			<dd>{roleLabel(preview.role)}</dd>
		</dl>
		{#if preview.account_exists}
			{#if !signedInAs}
				<Button class="w-full" href={withQuery(to.login(), { next: `/invite/${params.token}` })}>
					{m.invite_sign_in()}
				</Button>
			{:else if signedInAs.toLowerCase() !== preview.email.toLowerCase()}
				<div class="grid gap-3">
					<p class="text-sm">
						{m.invite_wrong_account({ current: signedInAs, email: preview.email })}
					</p>
					<Button
						variant="outline"
						class="w-full"
						onclick={() => signOut(`/invite/${params.token}`)}
					>
						{m.action_sign_out()}
					</Button>
				</div>
			{:else}
				<div class="grid gap-3">
					<FormError message={form.error} calm={form.calm} />
					<Button class="w-full" disabled={form.pending} onclick={() => accept()}>
						{form.pending ? m.state_working() : m.invite_accept()}
					</Button>
				</div>
			{/if}
		{:else}
			<form bind:this={formEl} class="grid gap-4" onsubmit={accept} novalidate>
				<FormError message={form.error} calm={form.calm} />
				<input
					type="email"
					name="username"
					autocomplete="username"
					value={preview.email}
					hidden
					readonly
				/>
				<Field id="invite-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={name}
							autocomplete="name"
							maxlength={80}
							oninput={() => form.clear('name')}
						/>
					{/snippet}
				</Field>
				<Field id="invite-password" label={m.field_password()} error={form.fields.password}>
					{#snippet children(props)}
						<PasswordInput
							{...props}
							bind:value={password}
							autocomplete="new-password"
							minlength={10}
							maxlength={256}
							placeholder={m.password_min_placeholder()}
							oninput={() => form.clear('password')}
						/>
					{/snippet}
				</Field>
				<Button type="submit" class="w-full" disabled={form.pending}>
					{form.pending ? m.state_working() : m.invite_create_account()}
				</Button>
			</form>
		{/if}
	{/if}
</AuthFrame>
