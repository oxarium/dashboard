<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import {
		INCIDENT_STATES,
		openIncident,
		statusKey,
		type ComponentName,
		type IncidentState,
		type StatusIncident
	} from './api';
	import { COMPONENT, INCIDENT } from './labels';

	/** A new incident on the public status page: what it is about and the first words on it. */
	let {
		open = $bindable(false),
		components,
		onopened
	}: {
		open?: boolean;
		/** The components this installation has. */
		components: readonly ComponentName[];
		onopened: (incident: StatusIncident) => void;
	} = $props();

	let title = $state('');
	let message = $state('');
	let stage = $state<IncidentState>('investigating');
	let chosen = $state<ComponentName[]>([]);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	$effect(() => {
		if (!open) return;
		title = message = '';
		stage = 'investigating';
		chosen = [];
		form.error = undefined;
		form.fields = {};
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		if (!title.trim()) errors.title = m.field_required();
		if (chosen.length === 0) errors.components = m.field_required();
		if (!message.trim()) errors.message = m.field_required();
		if (!form.setFields(errors)) return;
		await form.run(async () => {
			const incident = await openIncident({
				title: title.trim(),
				components: components.filter((name) => chosen.includes(name)),
				status: stage,
				message: message.trim()
			});
			await queryClient.invalidateQueries({ queryKey: statusKey });
			open = false;
			onopened(incident);
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{m.status_incident_open()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field id="incident-title" label={m.status_incident_title()} error={form.fields.title}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={title}
						maxlength={120}
						autocomplete="off"
						oninput={() => form.clear('title')}
					/>
				{/snippet}
			</Field>
			<fieldset class="grid gap-2.5">
				<legend class="mb-2.5 text-sm font-medium">{m.status_components()}</legend>
				<ul class="grid gap-x-4 gap-y-2.5 text-sm sm:grid-cols-2">
					{#each components as name (name)}
						<li>
							<label class="flex cursor-pointer items-center gap-2.5">
								<Checkbox
									checked={chosen.includes(name)}
									onCheckedChange={(next) => {
										chosen =
											next === true ? [...chosen, name] : chosen.filter((item) => item !== name);
										form.clear('components');
									}}
								/>
								{COMPONENT[name]()}
							</label>
						</li>
					{/each}
				</ul>
				{#if form.fields.components}
					<p class="text-sm text-danger-text" role="alert">{form.fields.components}</p>
				{/if}
			</fieldset>
			<fieldset>
				<legend class="sr-only">{m.field_state()}</legend>
				<div class="picks">
					{#each INCIDENT_STATES.filter((option) => option !== 'resolved') as option (option)}
						<label class="pick">
							<input
								type="radio"
								name="incident-state"
								value={option}
								checked={stage === option}
								class="sr-only"
								onchange={() => (stage = option)}
							/>
							{INCIDENT[option]()}
						</label>
					{/each}
				</div>
			</fieldset>
			<Field id="incident-message" label={m.status_incident_message()} error={form.fields.message}>
				{#snippet children(props)}
					<Textarea
						{...props}
						bind:value={message}
						rows={4}
						maxlength={1000}
						oninput={() => form.clear('message')}
					/>
				{/snippet}
			</Field>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : m.status_incident_open()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
