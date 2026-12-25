<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { MeResponse, TotpEnrollment } from '#lib/api/types.js';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import QrCode from '#lib/components/common/QrCode.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { onClientReset } from '#lib/features/auth/session.js';
	import { m } from '#lib/paraglide/messages.js';
	import { onDestroy, onMount, tick } from 'svelte';
	import RecoveryCodes from './RecoveryCodes.svelte';
	import { enableTotp, startTotp } from './api';
	import { notifyMfaEnabled } from './mfa';

	/**
	 * `autostart`: begin enrollment right away, so the QR code is already there when someone is
	 * sent here because it is required. `onenabled` runs after the recovery codes were acknowledged.
	 */
	let { autostart = false, onenabled }: { autostart?: boolean; onenabled?: () => void } = $props();

	let enrollment = $state<TotpEnrollment | null>(null);
	let codes = $state<string[] | null>(null);
	let code = $state('');
	let codeEl = $state<HTMLInputElement | null>(null);
	let codesHeading = $state<HTMLHeadingElement | null>(null);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const grouped = $derived(enrollment?.secret.replace(/(.{4})/g, '$1 ').trim() ?? '');

	function reset() {
		enrollment = null;
		codes = null;
		code = '';
	}
	onDestroy(() => {
		// Recovery codes were shown but "Done" was not pressed: still record the new state.
		if (codes) markEnabled();
		reset();
	});
	onDestroy(onClientReset(reset));

	function markEnabled() {
		queryClient.setQueryData<MeResponse>(keys.me, (me) =>
			me ? { ...me, account: { ...me.account, mfa_enabled: true, mfa_required: false } } : me
		);
	}

	function finish() {
		markEnabled();
		reset();
		onenabled?.();
	}

	async function start() {
		await form.run(async () => {
			enrollment = await startTotp();
			await tick();
			codeEl?.focus();
		});
	}

	onMount(() => {
		if (autostart) void start();
	});

	async function confirm(event: SubmitEvent) {
		event.preventDefault();
		if (!/^\d{6}$/.test(code)) {
			form.setFields({ code: m.mfa_code_format() });
			return;
		}
		await form.run(
			async () => {
				codes = await enableTotp(code);
				enrollment = null;
				code = '';
				// Changes are allowed from now on; errors that said otherwise clear themselves.
				notifyMfaEnabled();
				await tick();
				codesHeading?.focus();
			},
			{
				onError: (error) => {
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

{#if codes}
	<div class="grid gap-4">
		<h3 bind:this={codesHeading} tabindex="-1" class="font-semibold outline-none">
			{m.mfa_recovery_title()}
		</h3>
		<RecoveryCodes {codes} />
		<div><Button onclick={finish}>{m.action_done()}</Button></div>
	</div>
{:else if enrollment}
	<form bind:this={formEl} class="grid gap-5" onsubmit={confirm} novalidate>
		<FormError message={form.error} calm={form.calm} />
		<div class="flex flex-col items-start gap-x-6 gap-y-4 sm:flex-row">
			<QrCode value={enrollment.otpauth_uri} label={m.mfa_qr_label()} />
			<div class="grid min-w-0 flex-1 gap-2">
				<p class="text-sm">{m.mfa_scan()}</p>
				<span class="text-sm font-medium">{m.mfa_manual_key()}</span>
				<div class="flex items-center gap-2">
					<!-- Groups of four: a line ends between two of them. -->
					<code class="rounded-md bg-gray-3 px-2 py-1 font-mono text-[13px] select-all">
						{grouped}
					</code>
					<CopyButton value={enrollment.secret} size="icon-sm" variant="ghost" />
				</div>
			</div>
		</div>
		<Field id="totp-code" label={m.mfa_confirm_code()} error={form.fields.code} class="max-w-48">
			{#snippet children(props)}
				<Input
					{...props}
					bind:ref={codeEl}
					bind:value={code}
					inputmode="numeric"
					autocomplete="one-time-code"
					maxlength={6}
					placeholder="123456"
					class="font-mono tracking-widest"
					oninput={() => {
						code = code.replace(/\D/g, '').slice(0, 6);
						form.clear('code');
					}}
				/>
			{/snippet}
		</Field>
		<div class="flex gap-2">
			<Button type="submit" disabled={form.pending}>
				{form.pending ? m.state_verifying() : m.mfa_enable()}
			</Button>
			<Button type="button" variant="outline" onclick={reset}>{m.action_cancel()}</Button>
		</div>
	</form>
{:else}
	<div class="grid gap-3">
		<FormError message={form.error} calm={form.calm} />
		<div>
			<Button onclick={start} disabled={form.pending}>
				{form.pending ? m.state_working() : m.mfa_setup()}
			</Button>
		</div>
	</div>
{/if}
