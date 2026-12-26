<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { updateDataApi, type DataApi } from './api';

	/** How much one request may take: rows, and seconds for each of the three who ask. */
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

	const FIELDS = [
		{ key: 'max_rows', label: m.data_api_max_rows, per: 1, max: 10_000 },
		{ key: 'anon_timeout_ms', label: m.data_api_limit_anon, per: 1000, max: 60 },
		{ key: 'user_timeout_ms', label: m.data_api_limit_user, per: 1000, max: 60 },
		{ key: 'server_timeout_ms', label: m.data_api_limit_server, per: 1000, max: 60 }
	] as const;
	type Key = (typeof FIELDS)[number]['key'];

	let typed = $state<Record<Key, string>>({
		max_rows: '',
		anon_timeout_ms: '',
		user_timeout_ms: '',
		server_timeout_ms: ''
	});
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	$effect(() => {
		if (!open) return;
		for (const { key, per } of FIELDS) typed[key] = String(api[key] / per);
		form.fields = {};
		form.error = undefined;
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		const change: Partial<Record<Key, number>> = {};
		for (const { key, per, max } of FIELDS) {
			const value = Number(typed[key]);
			// Seconds may have a fraction, rows not.
			const whole = per > 1 || Number.isInteger(value);
			if (!whole || !(value >= 1 && value <= max))
				errors[key] = m.data_api_limit_range({ max: formatNumber(max) });
			else change[key] = Math.round(value * per);
		}
		if (!form.setFields(errors)) return;
		await form.run(async () => {
			onsaved(await updateDataApi(projectId, api, change));
			open = false;
			toast.success(m.data_api_saved());
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-4">
			<Dialog.Header>
				<Dialog.Title>{m.data_api_limits()}</Dialog.Title>
				<Dialog.Description>{m.data_api_limits_body()}</Dialog.Description>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<div class="grid gap-4 sm:grid-cols-2">
				{#each FIELDS as field (field.key)}
					<Field id="limit-{field.key}" label={field.label()} error={form.fields[field.key]}>
						{#snippet children(props)}
							<Input
								{...props}
								type="number"
								inputmode="decimal"
								min={1}
								max={field.max}
								step="any"
								bind:value={
									() => typed[field.key], (value) => (typed[field.key] = String(value ?? ''))
								}
								oninput={() => form.clear(field.key)}
							/>
						{/snippet}
					</Field>
				{/each}
			</div>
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
