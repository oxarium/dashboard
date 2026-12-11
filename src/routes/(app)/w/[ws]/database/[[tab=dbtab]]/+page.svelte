<script lang="ts">
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import DatabaseFrame from '#lib/features/databases/DatabaseFrame.svelte';
	import DatabaseTab from '#lib/features/databases/DatabaseTab.svelte';
	import { workspaceDatabaseQuery } from '#lib/features/databases/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const query = createQuery(() => workspaceDatabaseQuery(data.workspaceId));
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
		<EmptyState title={m.wsdb_empty()}>
			{#snippet action()}
				<Button variant="outline" href={to.workspaceSettings(ws.slug)}>{m.nav_settings()}</Button>
			{/snippet}
		</EmptyState>
	{/snippet}
	<DatabaseTab tab={page.params.tab} />
</DatabaseFrame>
