<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import AuthFrame from '#lib/components/common/AuthFrame.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { login, loginMfa } from '#lib/features/auth/api.js';
	import { safeNext } from '#lib/features/auth/redirect.js';
	import { m } from '#lib/paraglide/messages.js';
	import { resolvePath } from '#lib/routes.js';
	import { tick } from 'svelte';

	let email = $state('');
	let password = $state('');
	let code = $state('');
	let ticket = $state<string | null>(null);
	let useRecovery = $state(false);
	let notice = $state(
		page.url.searchParams.get('expired') === '1' ? m.login_session_expired() : ''
	);

	let formEl = $state<HTMLFormElement | null>(null);
	let codeEl = $state<HTMLInputElement | null>(null);
	const form = new FormController(() => formEl);

	const next = $derived(safeNext(page.url.searchParams.get('next')));

	async function finish() {
		password = '';
		code = '';
		ticket = null;
		await queryClient.resetQueries({ queryKey: keys.me });
		await goto(resolvePath(next), { replace: true });
	}

	async function submitPassword(event: SubmitEvent) {
		event.preventDefault();
		notice = '';
		const errors: Record<string, string> = {};
		if (!email.trim()) errors.email = m.field_required();
		if (!password) errors.password = m.field_required();
		if (!form.setFields(errors)) return;
		await form.run(async () => {
			const result = await login(email.trim(), password);
			if (result.status === 'mfa_required' && result.mfa_ticket) {
				ticket = result.mfa_ticket;
				await tick();
				codeEl?.focus();
				return;
			}
			await finish();
		});
	}

	async function submitCode(event?: SubmitEvent) {
		event?.preventDefault();
		if (!ticket) return;
		const value = code.trim();
		if (!value) {
			form.setFields({ code: m.field_required() });
			return;
		}
		await form.run(
			async () => {
				await loginMfa(ticket!, value);
				await finish();
			},
			{
				onError: (error) => {
					if (error.code === 'session_expired' || error.code === 'unauthenticated') {
						// The 5-minute ticket ran out: back to step one, email kept.
						ticket = null;
						code = '';
						form.error = m.login_mfa_expired();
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

	function onCodeInput() {
		if (!useRecovery) code = code.replace(/\D/g, '').slice(0, 6);
		form.clear('code');
		if (!useRecovery && code.length === 6) void submitCode();
	}

	async function toggleRecovery() {
		useRecovery = !useRecovery;
		code = '';
		form.clear('code');
		await tick();
		codeEl?.focus();
	}
</script>

<AuthFrame title={ticket ? m.login_mfa_title() : m.login_title()}>
	{#if !ticket}
		<form bind:this={formEl} class="grid gap-4" onsubmit={submitPassword} novalidate>
			{#if notice}
				<p role="status" class="rounded-lg border bg-gray-2 px-3 py-2 text-sm">{notice}</p>
			{/if}
			<FormError message={form.error} />
			<Field id="email" label={m.field_email()} error={form.fields.email}>
				{#snippet children(props)}
					<Input
						{...props}
						type="email"
						name="email"
						autocomplete="username"
						autocapitalize="off"
						spellcheck={false}
						required
						bind:value={email}
						oninput={() => form.clear('email')}
					/>
				{/snippet}
			</Field>
			<Field id="password" label={m.field_password()} error={form.fields.password}>
				{#snippet children(props)}
					<PasswordInput
						{...props}
						name="password"
						autocomplete="current-password"
						required
						bind:value={password}
						oninput={() => form.clear('password')}
					/>
				{/snippet}
			</Field>
			<Button type="submit" class="w-full" disabled={form.pending}>
				{form.pending ? m.state_signing_in() : m.login_submit()}
			</Button>
		</form>
	{:else}
		<form bind:this={formEl} class="grid gap-4" onsubmit={submitCode} novalidate>
			<FormError message={form.error} />
			<Field
				id="code"
				label={useRecovery ? m.login_recovery_label() : m.login_totp_label()}
				error={form.fields.code}
			>
				{#snippet children(props)}
					<Input
						{...props}
						bind:ref={codeEl}
						bind:value={code}
						name="code"
						autocomplete={useRecovery ? 'off' : 'one-time-code'}
						inputmode={useRecovery ? 'text' : 'numeric'}
						autocapitalize="off"
						spellcheck={false}
						maxlength={useRecovery ? 32 : 6}
						placeholder={useRecovery ? 'xxxxx-xxxxx' : '123456'}
						class="font-mono tracking-widest"
						oninput={onCodeInput}
					/>
				{/snippet}
			</Field>
			<Button type="submit" class="w-full" disabled={form.pending}>
				{form.pending ? m.state_verifying() : m.login_verify()}
			</Button>
			<Button type="button" variant="link" class="justify-self-center" onclick={toggleRecovery}>
				{useRecovery ? m.login_use_totp() : m.login_use_recovery()}
			</Button>
		</form>
	{/if}
</AuthFrame>
