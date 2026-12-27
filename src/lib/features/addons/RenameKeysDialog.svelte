<script lang="ts">
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { untrack } from 'svelte';
	import KeyFields from './KeyFields.svelte';
	import { changeAddon, refreshAddons, type Addon } from './api';
	import { emptyKeys } from './model';

	/**
	 * Other names for the variables, and fewer of the project's own names for parts of the address:
	 * the project's services get them at their next start.
	 */
	let { open = $bindable(false), addon }: { open?: boolean; addon: Addon } = $props();

	let keys = $state<Record<string, string>>({});
	let names = $state.raw(untrack(() => addon.names));
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	$effect(() => {
		if (open) return;
		keys = {};
		names = addon.names;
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
	const renamed = $derived(Object.keys(changed).length > 0);
	const fewer = $derived(names.length < addon.names.length);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!form.setFields(emptyKeys(keys))) return;
		await form.run(async () => {
			await changeAddon(addon.id, {
				...(renamed ? { variables: changed } : {}),
				...(fewer ? { names: Object.fromEntries(names.map((one) => [one.key, one.part])) } : {})
			});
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
			{#if names.length > 0}
				<ul class="-my-1 font-mono text-xs" data-testid="addon-names">
					{#each names as one (one.key)}
						<li class="flex min-h-9 items-center gap-3">
							<span class="min-w-0 truncate">{one.key}</span>
							<span class="min-w-0 flex-1 truncate text-gray-11">{one.text}</span>
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								aria-label="{m.action_remove()}: {one.key}"
								onclick={() => (names = names.filter((each) => each !== one))}
							>
								<Trash2Icon aria-hidden="true" />
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
			<Dialog.Footer>
				<Button type="submit" disabled={form.pending || !(renamed || fewer)}>
					{form.pending ? m.state_working() : m.action_save()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
