<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { updateDataApi, type DataApi } from './api';
	import { LIMITS, limitMs, type LimitField } from './limits';

	/** How long a request may run, by who sends it: seconds here, milliseconds in the API. */
	let {
		open = $bindable(false),
		projectId,
		api,
		onsaved
	}: {
		open?: boolean;
		projectId: string;
		api: DataApi;
		onsaved: (next: DataApi) => void;
	} = $props();

	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	let values = $state<Record<LimitField, string | number>>({
		anon_timeout_ms: '',
		user_timeout_ms: '',
		server_timeout_ms: ''
	});
	// What is set now, each time it opens; an answer that comes while it is open changes nothing.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			for (const { field } of LIMITS) values[field] = api[field] / 1000;
			form.setFields({});
		});
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const change: Partial<Record<LimitField, number>> = {};
		const wrong: Record<string, string> = {};
		for (const { field } of LIMITS) {
			const ms = limitMs(values[field]);
			if (ms === undefined) wrong[field] = m.data_api_limit_range();
			else if (ms !== api[field]) change[field] = ms;
		}
		if (!form.setFields(wrong)) return;
		await form.run(async () => {
			if (Object.keys(change).length > 0) {
				onsaved(await updateDataApi(projectId, api, change));
				toast.success(m.data_api_saved());
			}
			open = false;
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<form bind:this={formEl} class="grid gap-4" onsubmit={save} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.data_api_limit()}</Dialog.Title>
				<Dialog.Description>{m.data_api_limit_line()}</Dialog.Description>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#each LIMITS as { field, label } (field)}
				<Field id="data-api-{field}" label={label()} error={form.fields[field]}>
					{#snippet children(props)}
						<div class="relative">
							<Input
								{...props}
								aria-describedby={[props['aria-describedby'], `data-api-${field}-unit`]
									.filter(Boolean)
									.join(' ')}
								type="number"
								inputmode="decimal"
								min="1"
								max="60"
								step="any"
								bind:value={values[field]}
								class="pr-16 tabular-nums"
							/>
							<span
								id="data-api-{field}-unit"
								class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-gray-11"
							>
								{m.db_seconds_unit()}
							</span>
						</div>
					{/snippet}
				</Field>
			{/each}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_saving() : m.action_save()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
