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
	import { formatNumber } from '#lib/i18n/format.js';
	import { LIMITS, limitMs, limitRows, MOST_ROWS, type LimitField } from './limits';

	/**
	 * What one request may take: how many rows it gives, and how long it runs, by who sends it
	 * (seconds here, milliseconds in the API).
	 */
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
	let rows = $state<string | number>('');
	let values = $state<Record<LimitField, string | number>>({
		anon_timeout_ms: '',
		user_timeout_ms: '',
		server_timeout_ms: ''
	});
	// What is set now, each time it opens; an answer that comes while it is open changes nothing.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			rows = api.max_rows;
			for (const { field } of LIMITS) values[field] = api[field] / 1000;
			form.setFields({});
		});
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const change: Partial<Record<LimitField | 'max_rows', number>> = {};
		const wrong: Record<string, string> = {};
		const most = limitRows(rows);
		if (most === undefined)
			wrong.max_rows = m.data_api_rows_range({ max: formatNumber(MOST_ROWS) });
		else if (most !== api.max_rows) change.max_rows = most;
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
				<Dialog.Title>{m.data_api_limits()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field id="data-api-max_rows" label={m.data_api_rows()} error={form.fields.max_rows}>
				{#snippet children(props)}
					<Input
						{...props}
						type="number"
						inputmode="numeric"
						min="1"
						max={MOST_ROWS}
						step="1"
						bind:value={rows}
						class="tabular-nums"
					/>
				{/snippet}
			</Field>
			<fieldset class="grid gap-4">
				<legend class="mb-1 text-sm font-medium">{m.data_api_time_limits()}</legend>
				<p class="text-[13px] text-gray-11">{m.data_api_limit_line()}</p>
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
			</fieldset>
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
