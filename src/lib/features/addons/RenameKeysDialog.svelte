<script lang="ts">
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import KeyFields from './KeyFields.svelte';
	import { changeAddon, refreshAddons, type Addon } from './api';
	import { emptyKeys } from './model';

	/** Other names for the variables: the project's services get them at their next start. */
	let { open = $bindable(false), addon }: { open?: boolean; addon: Addon } = $props();

	let keys = $state<Record<string, string>>({});
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	$effect(() => {
		if (open) return;
		keys = {};
		form.setFields({});
	});
	const changed = $derived(
		Object.fromEntries(
			addon.variables
				.map((one) => [one.name, (keys[one.name] ?? one.key).trim(), one.key] as const)
				.filter(([, key, now]) => key !== now)
				.map(([name, key]) => [name, key])
		)
	);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!form.setFields(emptyKeys(keys))) return;
		await form.run(async () => {
			await changeAddon(addon.id, { variables: changed });
			await refreshAddons(addon.environment_id);
			open = false;
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header><Dialog.Title>{m.addon_rename_title()}</Dialog.Title></Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<KeyFields gives={addon.variables} bind:keys {form} hideLegend />
			<Dialog.Footer>
				<Button type="submit" disabled={form.pending || Object.keys(changed).length === 0}>
					{form.pending ? m.state_working() : m.action_save()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
