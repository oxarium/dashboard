<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { alertKeys, createChannel, type AlertChannel } from './api';
	import { tooManyMessages } from './labels';

	/**
	 * A new place for the workspace's alerts. Email without addresses goes to the owners and
	 * admins; a Telegram channel is made first and linked to its chat afterwards.
	 */
	let {
		open = $bindable(false),
		workspaceId,
		telegram,
		oncreated
	}: {
		open?: boolean;
		workspaceId: string;
		/** The installation has a bot. */
		telegram: boolean;
		oncreated: (channel: AlertChannel) => void;
	} = $props();

	const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
	let type = $state<'email' | 'telegram'>('email');
	let name = $state('');
	let addresses = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	$effect(() => {
		if (!open) return;
		type = 'email';
		name = addresses = '';
		form.error = undefined;
		form.fields = {};
	});

	/** "Try again in N minutes": the workspace has sent its messages for now. */
	let wait = $state<string>();

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const list = type === 'email' ? addresses.split(/[\s,;]+/).filter(Boolean) : [];
		const errors: Record<string, string> = {};
		if (list.length > 10) errors.addresses = m.field_too_many();
		else if (list.some((address) => !EMAIL.test(address)))
			errors.addresses = m.field_email_invalid();
		if (!form.setFields(errors)) return;
		wait = undefined;
		await form.run(
			async () => {
				const channel = await createChannel(workspaceId, {
					type,
					...(name.trim() ? { name: name.trim() } : {}),
					...(list.length > 0 ? { addresses: list } : {})
				});
				await queryClient.invalidateQueries({ queryKey: alertKeys.channels(workspaceId) });
				open = false;
				oncreated(channel);
			},
			{
				// The pace of confirmation emails is not a mistake in the form: a plain note with
				// when to try again, and what was typed stays.
				onError: (error) => {
					if (error.code !== 'rate_limited') return false;
					wait = tooManyMessages(error);
					return true;
				}
			}
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{m.alert_channel_add()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error ?? form.fields.type} />
			{#if wait}<p role="status" class="notice">{wait}</p>{/if}
			<fieldset>
				<legend class="sr-only">{m.field_type()}</legend>
				<div class="picks">
					{#each ['email', 'telegram'] as const as option (option)}
						<label class={['pick', option === 'telegram' && !telegram && 'opacity-50']}>
							<input
								type="radio"
								name="channel-type"
								value={option}
								checked={type === option}
								disabled={option === 'telegram' && !telegram}
								class="sr-only"
								onchange={() => (type = option)}
							/>
							{option === 'email' ? m.field_email() : m.alert_channel_telegram()}
						</label>
					{/each}
				</div>
			</fieldset>
			<Field id="channel-name" label={m.field_name()} error={form.fields.name}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={name}
						maxlength={60}
						autocomplete="off"
						oninput={() => form.clear('name')}
					/>
				{/snippet}
			</Field>
			{#if type === 'email'}
				<Field
					id="channel-addresses"
					label={m.alert_channel_addresses()}
					error={form.fields.addresses}
				>
					{#snippet children(props)}
						<Textarea
							{...props}
							bind:value={addresses}
							rows={3}
							maxlength={800}
							autocapitalize="none"
							spellcheck={false}
							placeholder={m.alert_channel_owners()}
							oninput={() => form.clear('addresses')}
						/>
					{/snippet}
				</Field>
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : m.alert_channel_add()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
