<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { ADDRESS_EXAMPLE, addressProblem, type AddressType } from './address';
	import { alertKeys, createChannel, type AlertChannel, type AlertChannelType } from './api';
	import { CHANNEL_TYPE, tooManyMessages } from './labels';

	/**
	 * A new place for the workspace's alerts. Email without addresses goes to the owners and
	 * admins; a Telegram channel is made first and linked to its chat afterwards; the others are
	 * one address each, and a webhook gets a key that is shown here and nowhere else.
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
	const TYPES = Object.keys(CHANNEL_TYPE) as AlertChannelType[];
	let type = $state<AlertChannelType>('email');
	/** The type, when it is one with an address to type in. */
	const target = $derived<AddressType | undefined>(
		type === 'email' || type === 'telegram' ? undefined : type
	);
	let name = $state('');
	let addresses = $state('');
	let url = $state('');
	/** A webhook that was just made, while its key is on the screen. */
	let made = $state.raw<AlertChannel>();
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	$effect(() => {
		// The key leaves the page with the dialog.
		made = undefined;
		if (!open) return;
		type = 'email';
		name = addresses = url = '';
		form.error = undefined;
		form.fields = {};
	});

	/** The form is gone with its focus: Done is the one thing left to press. */
	let doneButton = $state<HTMLElement | null>(null);
	$effect(() => doneButton?.focus());
	function done(channel: AlertChannel) {
		open = false;
		oncreated(channel);
	}

	/** "Try again in N minutes": the workspace has sent its messages for now. */
	let wait = $state<string>();

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const list = type === 'email' ? addresses.split(/[\s,;]+/).filter(Boolean) : [];
		const errors: Record<string, string> = {};
		if (list.length > 10) errors.addresses = m.field_too_many();
		else if (list.some((address) => !EMAIL.test(address)))
			errors.addresses = m.field_email_invalid();
		const problem = target && addressProblem(target, url);
		if (problem) errors.url = problem;
		if (!form.setFields(errors)) return;
		wait = undefined;
		await form.run(
			async () => {
				const channel = await createChannel(workspaceId, {
					type,
					...(name.trim() ? { name: name.trim() } : {}),
					...(list.length > 0 ? { addresses: list } : {}),
					...(target ? { url: url.trim() } : {})
				});
				await queryClient.invalidateQueries({ queryKey: alertKeys.channels(workspaceId) });
				if (channel.secret) made = channel;
				else done(channel);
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
		{#if made?.secret}
			{@const channel = made}
			<Dialog.Header>
				<Dialog.Title>{m.alert_channel_key()}</Dialog.Title>
				<Dialog.Description class="text-warning-text">{m.secret_shown_once()}</Dialog.Description>
			</Dialog.Header>
			<SecretValue value={made.secret} label={m.alert_channel_key()} />
			<Dialog.Footer>
				<Button bind:ref={doneButton} onclick={() => done(channel)}>{m.action_done()}</Button>
			</Dialog.Footer>
		{:else}
			<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
				<Dialog.Header>
					<Dialog.Title>{m.alert_channel_add()}</Dialog.Title>
				</Dialog.Header>
				<FormError message={form.error ?? form.fields.type} />
				{#if wait}<p role="status" class="notice">{wait}</p>{/if}
				<fieldset>
					<legend class="sr-only">{m.field_type()}</legend>
					<div class="picks">
						{#each TYPES as option (option)}
							<label class={['pick', option === 'telegram' && !telegram && 'opacity-50']}>
								<input
									type="radio"
									name="channel-type"
									value={option}
									checked={type === option}
									disabled={option === 'telegram' && !telegram}
									class="sr-only"
									onchange={() => {
										type = option;
										form.clear('url');
									}}
								/>
								{CHANNEL_TYPE[option]()}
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
				{:else if target}
					<Field id="channel-url" label={m.alert_channel_url()} error={form.fields.url}>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={url}
								type="url"
								maxlength={2048}
								autocomplete="off"
								spellcheck={false}
								placeholder={ADDRESS_EXAMPLE[target]}
								class="font-mono text-[13px]"
								oninput={() => form.clear('url')}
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
		{/if}
	</Dialog.Content>
</Dialog.Root>
