<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { login, loginMfa } from '#lib/features/auth/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { tick } from 'svelte';

	/**
	 * Email and password, then the code when the account has two-step verification. The sign-in
	 * page and the panel over a page whose session ended are both this form. A sign-in that
	 * already proved who it is another way (GitHub, Google, an emailed link) starts at the code,
	 * with the ticket it was given.
	 */
	let {
		email = $bindable(''),
		notice = '',
		mfa = $bindable(false),
		ids = '',
		start = null,
		ondone
	}: {
		email?: string;
		/** Said above the form until it is sent: why the person is here. */
		notice?: string;
		/** The form is at its second step (the frame's title follows it). */
		mfa?: boolean;
		/** Prefix for the fields' ids, where the form sits over a page with fields of its own. */
		ids?: string;
		/** A ticket for the second step, when the first was done elsewhere. */
		start?: string | null;
		ondone: () => Promise<unknown> | unknown;
	} = $props();

	let password = $state('');
	let code = $state('');
	// svelte-ignore state_referenced_locally
	let ticket = $state<string | null>(start);
	let useRecovery = $state(false);
	// svelte-ignore state_referenced_locally
	let said = $state(notice);
	$effect(() => {
		mfa = ticket !== null;
	});

	let formEl = $state<HTMLFormElement | null>(null);
	let codeEl = $state<HTMLInputElement | null>(null);
	const form = new FormController(() => formEl);

	async function finish() {
		password = '';
		code = '';
		ticket = null;
		await ondone();
	}

	async function submitPassword(event: SubmitEvent) {
		event.preventDefault();
		said = '';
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

{#if !ticket}
	<form bind:this={formEl} class="grid gap-4" onsubmit={submitPassword} novalidate>
		{#if said}
			<p role="status" class="text-sm text-gray-11">{said}</p>
		{/if}
		<FormError message={form.error} calm={form.calm} />
		<Field id="{ids}email" label={m.field_email()} error={form.fields.email}>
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
		<Field id="{ids}password" label={m.field_password()} error={form.fields.password}>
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
		<Button type="submit" size="lg" class="mt-1 w-full" disabled={form.pending}>
			{form.pending ? m.state_signing_in() : m.login_submit()}
		</Button>
	</form>
{:else}
	<form bind:this={formEl} class="grid gap-4" onsubmit={submitCode} novalidate>
		<FormError message={form.error} calm={form.calm} />
		<Field
			id="{ids}code"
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
