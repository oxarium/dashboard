<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { draftApi, onRecentSignInRequired, unwrap } from '#lib/api/client.js';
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
	import { loginPathFor } from '#lib/features/auth/redirect.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * README "Recent sign-in": an action that outlives a stolen session asks the person at the
	 * keyboard once more. The API client asks here and repeats the request after a yes; no page
	 * knows about it. Closing the dialog any way but confirming means the action did not happen.
	 */
	type Way = 'totp' | 'password' | 'sign_in';

	let open = $state(false);
	let way = $state<Way>('password');
	let code = $state('');
	let password = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	let answer: ((confirmed: boolean) => void) | undefined;

	function finish(confirmed: boolean) {
		const reply = answer;
		answer = undefined;
		open = false;
		reply?.(confirmed);
	}

	$effect(() => {
		onRecentSignInRequired(
			() =>
				new Promise<boolean>((resolve) => {
					const account = queryClient.getQueryData<MeResponse>(keys.me)?.account as
						(MeResponse['account'] & { confirm_with?: Way }) | undefined;
					way = account?.confirm_with ?? (account?.mfa_enabled ? 'totp' : 'password');
					code = '';
					password = '';
					form.fields = {};
					form.error = undefined;
					answer = resolve;
					open = true;
				})
		);
		return () => {
			onRecentSignInRequired(undefined);
			finish(false);
		};
	});
	// Escape, the close button, a click outside: declined.
	$effect(() => {
		if (!open && answer) finish(false);
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		if (way === 'totp' && !code.trim()) errors.code = m.field_required();
		if (way === 'password' && !password) errors.password = m.field_required();
		if (!form.setFields(errors)) return;
		await form.run(
			async () => {
				await unwrap(
					draftApi.POST('/v1/auth/confirm', {
						body: way === 'totp' ? { code: code.trim() } : { password }
					})
				);
				finish(true);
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

	// Without a password or a second factor, only a new sign-in confirms.
	async function signInAgain() {
		finish(false);
		await goto(loginPathFor(page.url));
	}
</script>

<Dialog.Root bind:open>
	<!-- Asked from anywhere, often from inside another dialog: it opens over it. -->
	<Dialog.Content above>
		<form bind:this={formEl} class="grid gap-4" onsubmit={submit} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.recent_title()}</Dialog.Title>
				<Dialog.Description>
					{way === 'sign_in' ? m.recent_body_sign_in() : m.recent_body()}
				</Dialog.Description>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#if way === 'totp'}
				<Field id="recent-code" label={m.mfa_code_or_recovery()} error={form.fields.code}>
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
			{:else if way === 'password'}
				<Field id="recent-password" label={m.field_password()} error={form.fields.password}>
					{#snippet children(props)}
						<PasswordInput
							{...props}
							bind:value={password}
							autocomplete="current-password"
							oninput={() => form.clear('password')}
						/>
					{/snippet}
				</Field>
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				{#if way === 'sign_in'}
					<Button type="button" onclick={signInAgain}>{m.recent_sign_in()}</Button>
				{:else}
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_working() : m.recent_confirm()}
					</Button>
				{/if}
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
