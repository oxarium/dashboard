<script lang="ts">
	import { afterNavigate, goto, replaceState } from '$app/navigation';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Meta } from '#lib/api/types.js';
	import AuthFrame from '#lib/components/common/AuthFrame.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { setup } from '#lib/features/auth/api.js';
	import '#lib/features/auth/setup-errors.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';

	const values = $state({ setup_token: '', name: '', email: '', password: '', workspace_name: '' });

	// The installer prints a link with the token in the fragment (`/setup#token=…`), which browsers
	// never send to a server. Take it into the form and out of the address bar and history.
	afterNavigate(({ to }) => {
		const url = to?.url;
		const token = url && new URLSearchParams(url.hash.slice(1)).get('token');
		if (!url || !token) return;
		values.setup_token = token;
		replaceState(url.pathname + url.search, {});
	});
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	function validate(): boolean {
		const errors: Record<string, string> = {};
		if (!values.setup_token.trim()) errors.setup_token = m.field_required();
		if (!values.name.trim()) errors.name = m.field_required();
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
			errors.email = m.field_email_invalid();
		if (values.password.length < 10) errors.password = m.field_password_too_short();
		if (!values.workspace_name.trim()) errors.workspace_name = m.field_required();
		return form.setFields(errors);
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!validate()) return;
		await form.run(
			async () => {
				const result = await setup({
					setup_token: values.setup_token.trim(),
					name: values.name.trim(),
					email: values.email.trim(),
					password: values.password,
					workspace_name: values.workspace_name.trim()
				});
				queryClient.setQueryData<Meta>(
					keys.meta,
					(meta) => meta && { ...meta, setup_required: false }
				);
				queryClient.setQueryData(keys.me, {
					account: result.account,
					workspaces: [result.workspace]
				});
				values.password = '';
				const home = to.workspace(result.workspace.slug);
				// The first owner is an operator and must turn on two-step verification before
				// changing anything: go straight to the setup, then on to the workspace.
				await goto(
					result.account.mfa_required && !result.account.mfa_enabled
						? withQuery(to.security(), { next: home })
						: home,
					{ replace: true }
				);
			},
			{
				onError: (error) => {
					if (error.code === 'setup_token_invalid') {
						form.fields = { setup_token: error.message };
						return true;
					}
					if (error.code === 'already_set_up') {
						void goto(to.login(), { replace: true });
						return true;
					}
					return false;
				}
			}
		);
	}
</script>

<AuthFrame title={m.setup_title()}>
	<form bind:this={formEl} class="grid gap-4" onsubmit={submit} novalidate>
		<FormError message={form.error} calm={form.calm} />
		<Field
			id="setup_token"
			label={m.setup_token_label()}
			hint={m.setup_token_hint()}
			error={form.fields.setup_token}
		>
			{#snippet children(props)}
				<Input
					{...props}
					bind:value={values.setup_token}
					autocomplete="off"
					autocapitalize="off"
					spellcheck={false}
					class="font-mono"
					oninput={() => form.clear('setup_token')}
				/>
			{/snippet}
		</Field>
		<Field id="name" label={m.field_name()} error={form.fields.name}>
			{#snippet children(props)}
				<Input
					{...props}
					bind:value={values.name}
					autocomplete="name"
					maxlength={80}
					oninput={() => form.clear('name')}
				/>
			{/snippet}
		</Field>
		<Field id="email" label={m.field_email()} error={form.fields.email}>
			{#snippet children(props)}
				<Input
					{...props}
					type="email"
					bind:value={values.email}
					autocomplete="email"
					autocapitalize="off"
					spellcheck={false}
					maxlength={254}
					oninput={() => form.clear('email')}
				/>
			{/snippet}
		</Field>
		<Field id="password" label={m.field_password()} error={form.fields.password}>
			{#snippet children(props)}
				<PasswordInput
					{...props}
					bind:value={values.password}
					autocomplete="new-password"
					minlength={10}
					maxlength={256}
					placeholder={m.password_min_placeholder()}
					oninput={() => form.clear('password')}
				/>
			{/snippet}
		</Field>
		<Field id="workspace_name" label={m.field_workspace_name()} error={form.fields.workspace_name}>
			{#snippet children(props)}
				<Input
					{...props}
					bind:value={values.workspace_name}
					autocomplete="organization"
					maxlength={64}
					oninput={() => form.clear('workspace_name')}
				/>
			{/snippet}
		</Field>
		<Button type="submit" class="w-full" disabled={form.pending}>
			{form.pending ? m.state_working() : m.setup_submit()}
		</Button>
	</form>
</AuthFrame>
