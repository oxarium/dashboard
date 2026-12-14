<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import {
		createWebhook,
		eventsToSave,
		updateWebhook,
		validWebhookUrl,
		WEBHOOK_EVENT_GROUPS,
		webhookKeys,
		type Webhook,
		type WebhookEvent
	} from './api';

	/** A new address for the environment's backend, or with `editing` a change to one. */
	let {
		open = $bindable(false),
		environmentId,
		editing
	}: { open?: boolean; environmentId: string; editing?: Webhook | undefined } = $props();

	const shell = useShell();
	const GROUP_LABEL = {
		users: m.webhook_group_users,
		payments: m.webhook_group_payments,
		subscriptions: m.webhook_group_subscriptions,
		balances: m.webhook_group_balances,
		databases: m.webhook_group_databases
	};
	// Only the pillars this server runs; an event of another one the endpoint already has stays.
	const groups = $derived(WEBHOOK_EVENT_GROUPS.filter((group) => shell.has(group.feature)));

	let url = $state('');
	let everything = $state(true);
	let chosen = $state<WebhookEvent[]>([]);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (!open) return;
		url = editing?.url ?? '';
		everything = editing ? editing.events.includes('*') : true;
		chosen = editing ? editing.events.filter((event) => event !== '*') : [];
		form.error = undefined;
		form.fields = {};
	});

	function choose(event: WebhookEvent, on: boolean) {
		chosen = on ? [...chosen, event] : chosen.filter((other) => other !== event);
		form.clear('events');
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const address = url.trim();
		const errors: Record<string, string> = {};
		if (!address) errors.url = m.field_required();
		else if (address.includes('#')) errors.url = m.webhook_url_fragment();
		else if (!validWebhookUrl(address)) errors.url = m.webhook_url_invalid();
		if (!everything && chosen.length === 0) errors.events = m.webhook_events_some();
		if (!form.setFields(errors)) return;
		const events: WebhookEvent[] = everything ? ['*'] : eventsToSave(chosen);
		await form.run(
			async () => {
				if (editing) await updateWebhook(editing.id, { url: address, events });
				else await createWebhook(environmentId, { url: address, events, enabled: true });
				void queryClient.invalidateQueries({ queryKey: webhookKeys.all(environmentId) });
				toast.success(editing ? m.webhook_saved() : m.webhook_added());
				open = false;
			},
			{
				onError: (error) => {
					if (error.problem !== 'webhook_limit_reached') return false;
					form.error = m.webhook_limit_reached();
					void queryClient.invalidateQueries({ queryKey: webhookKeys.all(environmentId) });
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
				<Dialog.Title>{editing ? m.webhook_edit() : m.webhook_add()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field id="webhook-url" label={m.webhook_url()} error={form.fields.url}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={url}
						placeholder="https://api.example.com/webhooks/oxarium"
						maxlength={500}
						inputmode="url"
						autocomplete="off"
						autocapitalize="none"
						spellcheck={false}
						class="font-mono text-[13px]"
						oninput={() => form.clear('url')}
					/>
				{/snippet}
			</Field>
			<fieldset class="grid gap-3">
				<legend class="sr-only">{m.webhook_events()}</legend>
				<div class="flex items-center gap-3 border-y border-line py-3">
					<span id="webhook-all" class="flex-1 text-sm font-medium">{m.webhook_events_all()}</span>
					<Switch
						checked={everything}
						labelledby="webhook-all"
						onchange={(next) => {
							everything = next;
							form.clear('events');
						}}
					/>
				</div>
				{#if !everything}
					<div class="grid max-h-80 gap-4 overflow-y-auto px-1">
						{#each groups as group (group.group)}
							<fieldset class="grid gap-2.5">
								<legend class="mb-2.5 text-xs font-medium tracking-wide text-gray-11 uppercase">
									{GROUP_LABEL[group.group]()}
								</legend>
								<ul class="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
									{#each group.events as name (name)}
										<li>
											<label class="flex cursor-pointer items-center gap-2.5 font-mono text-[13px]">
												<Checkbox
													checked={chosen.includes(name)}
													onCheckedChange={(next) => choose(name, next)}
												/>
												{name}
											</label>
										</li>
									{/each}
								</ul>
							</fieldset>
						{/each}
					</div>
					{#if form.fields.events}
						<p class="text-sm text-danger-text" role="alert">{form.fields.events}</p>
					{/if}
				{/if}
			</fieldset>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : editing ? m.action_save() : m.webhook_add()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
