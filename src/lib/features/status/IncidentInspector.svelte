<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import Inspector from '#lib/components/common/Inspector.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { dateTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import {
		INCIDENT_STATES,
		addIncidentUpdate,
		statusKey,
		type IncidentState,
		type StatusIncident
	} from './api';
	import { COMPONENT, INCIDENT, incidentView } from './labels';

	/**
	 * One open incident: what the status page says about it so far, newest first, and the next
	 * update. An update that says Resolved closes the incident and takes it off the page.
	 */
	let { incident, onclose }: { incident: StatusIncident; onclose: () => void } = $props();

	const updates = $derived([...incident.updates].reverse());
	// The page keys this component by incident, so its state now is the one to start from.
	// svelte-ignore state_referenced_locally
	let stage = $state<IncidentState>(incident.status);
	let message = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!form.setFields(message.trim() ? {} : { message: m.field_required() })) return;
		await form.run(async () => {
			await addIncidentUpdate(incident.id, { status: stage, message: message.trim() });
			await queryClient.invalidateQueries({ queryKey: statusKey });
			message = '';
			if (stage === 'resolved') {
				toast.success(m.status_incident_closed());
				onclose();
			}
		});
	}
</script>

<Inspector title={incident.title} {onclose}>
	<div class="grid gap-6 text-sm">
		<div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
			<StatusBadge view={incidentView(incident.status)} />
			<span class="text-gray-11">
				{incident.components.map((name) => COMPONENT[name]()).join(', ')}
			</span>
		</div>

		<ol class="grid gap-4" aria-label={m.status_incident_updates()}>
			{#each updates as update (update.at)}
				<li class="grid gap-1">
					<p class="flex flex-wrap items-baseline gap-x-3 text-[13px]">
						<span class="font-medium">{INCIDENT[update.status]()}</span>
						<span class="text-gray-11">{dateTime(update.at)}</span>
					</p>
					<p class="break-words whitespace-pre-line">{update.message}</p>
				</li>
			{/each}
		</ol>

		<form
			bind:this={formEl}
			onsubmit={submit}
			novalidate
			class="grid gap-4 border-t border-line pt-5"
		>
			<FormError message={form.error} calm={form.calm} />
			<fieldset>
				<legend class="sr-only">{m.field_state()}</legend>
				<div class="picks">
					{#each INCIDENT_STATES as option (option)}
						<label class="pick">
							<input
								type="radio"
								name="update-state"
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
			<Field id="update-message" label={m.status_incident_message()} error={form.fields.message}>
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
			<div>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : m.status_incident_post()}
				</Button>
			</div>
		</form>
	</div>
</Inspector>
