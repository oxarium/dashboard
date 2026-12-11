<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import DisableTotpDialog from '#lib/features/account/DisableTotpDialog.svelte';
	import TotpSetup from '#lib/features/account/TotpSetup.svelte';
	import { changePassword } from '#lib/features/account/api.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { resumeTarget } from '#lib/features/account/mfa.js';
	import { m } from '#lib/paraglide/messages.js';
	import { resolvePath, to } from '#lib/routes.js';
	import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
	import { toast } from 'svelte-sonner';

	const shell = useShell();
	// Captured once: sent here because two-step verification is required (WS-04).
	const required = shell.mfaPending;
	const resume = resumeTarget(page.url.searchParams.get('next'), to.security());

	async function enabled() {
		toast.success(m.mfa_enabled_toast());
		if (resume) await goto(resolvePath(resume), { replace: true });
	}
	let current = $state('');
	let next = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	let disabling = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		if (!current) errors.current_password = m.field_required();
		if (next.length < 10) errors.new_password = m.field_password_too_short();
		if (!form.setFields(errors)) return;
		await form.run(
			async () => {
				await changePassword(current, next);
				current = '';
				next = '';
				void queryClient.invalidateQueries({ queryKey: keys.sessions });
				toast.success(m.password_changed());
			},
			{
				onError: (error) => {
					if (error.code === 'invalid_credentials') {
						form.fields = { current_password: m.error_wrong_password() };
						return true;
					}
					return false;
				}
			}
		);
	}
</script>

<PageHeader title={m.nav_security()} />

{#snippet passwordSection()}
	<section class="rounded-xl border bg-surface" aria-labelledby="password-heading">
		<form bind:this={formEl} onsubmit={submit} novalidate>
			<div class="grid gap-4 p-5">
				<h2 id="password-heading" class="text-base font-semibold">{m.password_title()}</h2>
				<!-- Lets password managers attach the new password to the right account. -->
				<input
					type="email"
					name="username"
					autocomplete="username"
					value={shell.account.email}
					hidden
					readonly
				/>
				<FormError message={form.error} />
				<Field
					id="current-password"
					label={m.password_current()}
					error={form.fields.current_password}
				>
					{#snippet children(props)}
						<PasswordInput
							{...props}
							bind:value={current}
							autocomplete="current-password"
							oninput={() => form.clear('current_password')}
						/>
					{/snippet}
				</Field>
				<Field id="new-password" label={m.password_new()} error={form.fields.new_password}>
					{#snippet children(props)}
						<PasswordInput
							{...props}
							bind:value={next}
							autocomplete="new-password"
							minlength={10}
							maxlength={256}
							placeholder={m.password_min_placeholder()}
							oninput={() => form.clear('new_password')}
						/>
					{/snippet}
				</Field>
			</div>
			<div class="flex justify-end border-t px-5 py-3">
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_saving() : m.password_submit()}
				</Button>
			</div>
		</form>
	</section>
{/snippet}

{#snippet mfaSection()}
	<section
		class="rounded-xl border bg-surface p-5 {required && !shell.account.mfa_enabled
			? 'border-warning-line'
			: ''}"
		aria-labelledby="mfa-heading"
	>
		<div class="mb-4 flex flex-wrap items-center gap-3">
			<h2 id="mfa-heading" class="text-base font-semibold">{m.mfa_title()}</h2>
			{#if shell.account.mfa_enabled}
				<span
					class="inline-flex items-center gap-1 rounded-md border border-success-text/30 bg-success-subtle px-1.5 text-xs font-medium text-success-text"
				>
					<ShieldCheckIcon class="size-3" aria-hidden="true" />{m.mfa_on()}
				</span>
			{:else}
				<span class="rounded-md border bg-gray-3 px-1.5 text-xs font-medium text-gray-11">
					{m.mfa_off()}
				</span>
			{/if}
		</div>
		{#if shell.account.mfa_enabled}
			<Button variant="destructive" onclick={() => (disabling = true)}>{m.mfa_disable()}</Button>
		{:else}
			{#if shell.mfaPending}
				<p class="mb-4 text-sm text-warning-text">{m.mfa_required_reason()}</p>
			{/if}
			<TotpSetup autostart={required} onenabled={enabled} />
		{/if}
	</section>
	<DisableTotpDialog bind:open={disabling} />
{/snippet}

<div class="grid max-w-2xl gap-8">
	{#if required}
		{@render mfaSection()}
		{@render passwordSection()}
	{:else}
		{@render passwordSection()}
		{#if shell.has('mfa')}
			{@render mfaSection()}
		{/if}
	{/if}
</div>
