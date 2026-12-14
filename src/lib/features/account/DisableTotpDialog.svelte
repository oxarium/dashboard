<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { MeResponse } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { disableTotp } from './api';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	let password = $state('');
	let code = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (!open) {
			password = '';
			code = '';
		}
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		if (!password) errors.password = m.field_required();
		if (!code.trim()) errors.code = m.field_required();
		if (!form.setFields(errors)) return;
		await form.run(
			async () => {
				await disableTotp(password, code.trim());
				queryClient.setQueryData<MeResponse>(keys.me, (me) =>
					me ? { ...me, account: { ...me.account, mfa_enabled: false } } : me
				);
				toast.success(m.mfa_disabled_toast());
				open = false;
			},
			{
				onError: (error) => {
					if (error.code === 'invalid_credentials') {
						form.fields = { password: m.error_wrong_password() };
						return true;
					}
					if (error.code === 'mfa_invalid') {
						form.fields = { code: error.message };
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
		<form bind:this={formEl} class="grid gap-4" onsubmit={submit} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.mfa_disable_title()}</Dialog.Title>
				<Dialog.Description>{m.mfa_disable_body()}</Dialog.Description>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field id="disable-password" label={m.field_password()} error={form.fields.password}>
				{#snippet children(props)}
					<PasswordInput
						{...props}
						bind:value={password}
						autocomplete="current-password"
						oninput={() => form.clear('password')}
					/>
				{/snippet}
			</Field>
			<Field id="disable-code" label={m.mfa_code_or_recovery()} error={form.fields.code}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={code}
						autocomplete="one-time-code"
						autocapitalize="off"
						spellcheck={false}
						class="font-mono"
						oninput={() => form.clear('code')}
					/>
				{/snippet}
			</Field>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" variant="destructive-solid" disabled={form.pending}>
					{form.pending ? m.state_working() : m.mfa_disable()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
