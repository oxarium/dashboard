<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { dbKeys } from './keys';
	import { queryClient } from '#lib/api/query-client.js';
	import type { WorkspaceDatabaseAccess } from '#lib/api/types.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { createWorkspaceDatabase, workspaceAccessQuery, workspaceDatabaseQuery } from './api';
	import GatedButton from './GatedButton.svelte';
	import GrantsDialog from './GrantsDialog.svelte';
	import { grantSummary } from './grants';
	import { roleGate } from './permissions';
	import { databaseStatusView } from './status';

	/** Workspace settings: create the Workspace DB, see each project's role, edit its grants. */
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const database = createQuery(() => workspaceDatabaseQuery(ws.id));
	const db = $derived(database.data ?? null);
	const access = createQuery(() => ({ ...workspaceAccessQuery(ws.id), enabled: Boolean(db) }));
	const createGate = $derived(roleGate(shell.role, 'workspace_create', true));
	const accessGate = $derived(roleGate(shell.role, 'workspace_access', true));

	let creating = $state(false);
	async function create() {
		creating = true;
		try {
			const created = await createWorkspaceDatabase(ws.id);
			queryClient.setQueryData(dbKeys.workspaceDatabase(ws.id), created);
			toast.success(m.wsdb_creating());
		} catch (error) {
			toast.error(describeError(error));
			void database.refetch();
		} finally {
			creating = false;
		}
	}

	let editing = $state<WorkspaceDatabaseAccess | null>(null);
	let editOpen = $state(false);
</script>

<section class="rounded-xl border bg-surface" aria-labelledby="workspace-database">
	<div class="grid gap-4 p-5">
		<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
			<h2 id="workspace-database" class="text-base font-semibold">{m.wsdb_title()}</h2>
			{#if db}
				<StatusBadge view={databaseStatusView(db.status)} />
				<code class="font-mono text-[12.5px] text-gray-11">{db.ref}</code>
				<Button variant="outline" size="sm" class="ml-auto" href={to.workspaceDatabase(ws.slug)}>
					{m.wsdb_open()}
				</Button>
			{/if}
		</div>

		{#if database.isPending}
			<RowsSkeleton rows={2} columns={3} />
		{:else if database.isError}
			<QueryError error={database.error} retry={() => database.refetch()} />
		{:else if !db}
			<div class="flex flex-wrap items-center gap-3">
				<p class="flex-1 text-sm text-gray-11">{m.wsdb_empty()}</p>
				<GatedButton
					gate={createGate}
					variant="default"
					size="default"
					disabled={creating}
					onclick={create}
				>
					{creating ? m.state_working() : m.wsdb_create()}
				</GatedButton>
			</div>
		{:else}
			<div class="grid gap-2">
				<h3 class="text-sm font-medium">{m.wsdb_access()}</h3>
				{#if access.isPending}
					<RowsSkeleton rows={3} columns={3} />
				{:else if access.isError}
					<QueryError error={access.error} retry={() => access.refetch()} />
				{:else if (access.data ?? []).length === 0}
					<p class="text-sm text-gray-11">{m.wsdb_no_projects()}</p>
				{:else}
					<div class="overflow-x-auto rounded-lg border">
						<Table.Root>
							<Table.Header>
								<Table.Row class="hover:bg-transparent">
									<Table.Head>{m.field_project()}</Table.Head>
									<Table.Head class="hidden sm:table-cell">{m.wsdb_role()}</Table.Head>
									<Table.Head>{m.wsdb_grants()}</Table.Head>
									<Table.Head class="w-12">
										<span class="sr-only">{m.field_actions()}</span>
									</Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each access.data ?? [] as item (item.project_id)}
									<Table.Row>
										<Table.Cell class="font-medium">{item.project_name}</Table.Cell>
										<Table.Cell class="hidden font-mono text-[12.5px] text-gray-11 sm:table-cell">
											{item.role}
										</Table.Cell>
										<Table.Cell class="max-w-80">
											{#if item.grants.length === 0}
												<span class="text-sm text-gray-11">{m.wsdb_grants_none()}</span>
											{:else}
												<ul class="grid gap-0.5 font-mono text-[12.5px]">
													{#each item.grants as grant (grant.table)}
														<li class="truncate">{grantSummary(grant)}</li>
													{/each}
												</ul>
											{/if}
										</Table.Cell>
										<Table.Cell class="text-right">
											<GatedButton
												gate={accessGate}
												variant="ghost"
												size="icon-sm"
												label={m.wsdb_edit_named({ project: item.project_name })}
												onclick={() => {
													editing = item;
													editOpen = true;
												}}
											>
												<PencilIcon aria-hidden="true" />
											</GatedButton>
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>
				{/if}
			</div>
		{/if}
	</div>
</section>

<GrantsDialog bind:open={editOpen} workspaceId={ws.id} access={editing} />
