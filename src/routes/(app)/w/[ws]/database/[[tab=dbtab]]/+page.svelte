<script lang="ts">
	import { page } from '$app/state';
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import DatabaseFrame from '#lib/features/databases/DatabaseFrame.svelte';
	import DatabaseTab from '#lib/features/databases/DatabaseTab.svelte';
	import { createWorkspaceDatabase, workspaceDatabaseQuery } from '#lib/features/databases/api.js';
	import { dbKeys } from '#lib/features/databases/keys.js';
	import { roleGate } from '#lib/features/databases/permissions.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import DatabaseIcon from '@lucide/svelte/icons/database';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const query = createQuery(() => workspaceDatabaseQuery(data.workspaceId));

	// Created right here, not a trip to Settings; someone who may not is told who can.
	const gate = $derived(roleGate(shell.role, 'workspace_create', true));
	let creating = $state(false);
	async function create() {
		creating = true;
		try {
			const created = await createWorkspaceDatabase(data.workspaceId);
			queryClient.setQueryData(dbKeys.workspaceDatabase(data.workspaceId), created);
			toast.success(m.wsdb_creating());
		} catch (error) {
			toast.error(describeError(error));
			void query.refetch();
		} finally {
			creating = false;
		}
	}
</script>

<DatabaseFrame
	db={query.data}
	pending={query.isPending}
	error={query.error}
	retry={() => query.refetch()}
	scope={{
		production: true,
		label: ws.name,
		envName: undefined,
		variablesHref: undefined,
		base: to.workspaceDatabase(ws.slug)
	}}
>
	{#snippet empty()}
		<EmptyState
			title={m.wsdb_empty()}
			icon={DatabaseIcon}
			{...gate.allowed ? {} : { note: gate.reason }}
		>
			{#snippet action()}
				{#if gate.allowed}
					<Button onclick={create} disabled={creating}>{m.wsdb_create()}</Button>
				{/if}
			{/snippet}
		</EmptyState>
	{/snippet}
	<DatabaseTab tab={page.params.tab} />
</DatabaseFrame>
