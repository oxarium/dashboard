<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { addressProblem, type AddressType } from './address';
	import { alertKeys, renewSecret, updateChannel, type AlertChannel } from './api';

	/**
	 * Where a Discord, Slack or webhook channel sends. Whoever has the address can write there, so
	 * it is only ever replaced; a webhook also has the key that its receiver checks messages with.
	 */
	let {
		workspaceId,
		channel
	}: { workspaceId: string; channel: AlertChannel & { type: AddressType } } = $props();

	let url = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	async function save(event: SubmitEvent) {
		event.preventDefault();
		const problem = addressProblem(channel.type, url);
		if (!form.setFields(problem ? { url: problem } : {})) return;
		await form.run(async () => {
			await updateChannel(channel.id, { url: url.trim() });
			await queryClient.invalidateQueries({ queryKey: alertKeys.channels(workspaceId) });
			url = '';
			toast.success(m.alert_channel_url_saved());
		});
	}

	let renewing = $state(false);
	/** The new key, until the panel closes. */
	let secret = $state<string>();
</script>

<form bind:this={formEl} onsubmit={save} novalidate class="grid gap-1.5">
	<FormError message={form.error} calm={form.calm} />
	<Field id="channel-address" label={m.alert_channel_url()} error={form.fields.url}>
		{#snippet children(props)}
			<div class="flex gap-2">
				<Input
					{...props}
					bind:value={url}
					type="url"
					maxlength={2048}
					autocomplete="off"
					spellcheck={false}
					placeholder={channel.url_hint ?? undefined}
					class="font-mono text-[13px]"
					oninput={() => form.clear('url')}
				/>
				{#if url.trim()}
					<Button type="submit" variant="outline" disabled={form.pending}>{m.action_save()}</Button>
				{/if}
			</div>
		{/snippet}
	</Field>
</form>

{#if channel.type === 'webhook'}
	<div class="grid gap-2">
		<div class="flex items-center gap-3">
			<span class="flex-1 font-medium">{m.alert_channel_key()}</span>
			<Button variant="outline" size="sm" onclick={() => (renewing = true)}>
				{m.alert_channel_key_new()}
			</Button>
		</div>
		{#if secret}
			<SecretValue value={secret} label={m.alert_channel_key()} />
			<p class="text-warning-text">{m.secret_shown_once()}</p>
		{/if}
	</div>
	<ConfirmDialog
		bind:open={renewing}
		title={m.alert_channel_key_title()}
		description={m.alert_channel_key_note()}
		confirmLabel={m.alert_channel_key_new()}
		onConfirm={async () => (secret = await renewSecret(channel.id))}
	/>
{/if}
