<script lang="ts">
	import { hasCode } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { definitionKeys, definitionsQuery, deleteService } from './definitions-api';

	/** A service goes: it stops wherever it runs, and the project has it no more. */
	let {
		open = $bindable(false),
		projectId,
		id,
		name
	}: { open?: boolean; projectId: string; id: string; name: string } = $props();

	const definitions = createQuery(() => ({ ...definitionsQuery(projectId), enabled: open }));
	const definition = $derived(definitions.data?.find((one) => one.id === id));
	const description = $derived(
		[
			m.definitions_delete_body(),
			Object.keys(definition?.config.disks ?? {}).length > 0 && m.definitions_delete_disks(),
			(definition?.config_keys_from_file.length ?? 0) > 0 && m.definitions_delete_file()
		]
			.filter(Boolean)
			.join(' ')
	);

	async function remove(typed: string) {
		await deleteService(id, typed);
		queryClient.setQueryData(definitionKeys.list(projectId), (list: typeof definitions.data) =>
			list?.filter((one) => one.id !== id)
		);
		void queryClient.invalidateQueries({ queryKey: definitionKeys.list(projectId) });
		void queryClient.invalidateQueries({ queryKey: ['environment'] });
		void queryClient.invalidateQueries({ queryKey: keys.projectSummaries(projectId) });
		toast.success(m.definitions_deleted({ name }));
	}
</script>

<TypeToConfirm
	bind:open
	title={m.definitions_delete_title({ name })}
	{description}
	{name}
	confirmLabel={m.definitions_delete_action()}
	onConfirm={remove}
	failure={(error) => (hasCode(error, 'conflict') ? m.definitions_delete_under_way() : undefined)}
/>
