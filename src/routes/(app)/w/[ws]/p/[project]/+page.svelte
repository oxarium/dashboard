<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Environment } from '#lib/api/types.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EnvBadge from '#lib/components/common/EnvBadge.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import CreateEnvironmentDialog from '#lib/features/environments/CreateEnvironmentDialog.svelte';
	import { deleteEnvironment, environmentsQuery } from '#lib/features/environments/api.js';
	import { projectDatabasesQuery } from '#lib/features/databases/api.js';
	import { databaseStatusView } from '#lib/features/databases/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const shell = useShell();
	const environments = createQuery(() => environmentsQuery(data.projectId));
	const withDatabases = $derived(shell.has('databases'));
	const databases = createQuery(() => ({
		...projectDatabasesQuery(data.projectId),
		enabled: withDatabases
	}));
	const databaseByEnv = $derived(
		new Map((databases.data ?? []).map((db) => [db.environment_id, db] as const))
	);
	let creating = $state(false);
	let removing = $state<Environment | null>(null);
	let confirmOpen = $state(false);

	async function remove() {
		const env = removing;
		if (!env) return;
		await deleteEnvironment(env.id);
		queryClient.setQueryData<Environment[]>(keys.environments(data.projectId), (list) =>
			list?.filter((e) => e.id !== env.id)
		);
		queryClient.removeQueries({ queryKey: keys.variables(env.id) });
		toast.success(m.environments_deleted({ name: env.name }));
	}
</script>

<PageHeader title={m.nav_environments()}>
	{#snippet actions()}
		{#if shell.can('developer') && shell.has('environments')}
			<Button onclick={() => (creating = true)}>{m.environments_create()}</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if environments.isPending}
	<RowsSkeleton rows={3} columns={4} />
{:else if environments.isError}
	<QueryError error={environments.error} retry={() => environments.refetch()} />
{:else}
	<div class="overflow-hidden rounded-xl border bg-surface">
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head>{m.field_name()}</Table.Head>
					<Table.Head>{m.field_kind()}</Table.Head>
					<Table.Head class="text-right">{m.nav_variables()}</Table.Head>
					{#if withDatabases}
						<Table.Head class="hidden sm:table-cell">{m.nav_database()}</Table.Head>
					{/if}
					<Table.Head class="hidden text-right sm:table-cell">{m.field_created()}</Table.Head>
					<Table.Head class="w-12"><span class="sr-only">{m.field_actions()}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each environments.data ?? [] as env (env.id)}
					<Table.Row>
						<Table.Cell>
							<a
								class="font-mono text-[13px] font-medium hover:underline"
								href={to.variables(shell.workspace!.slug, data.projectId, env.name)}
							>
								{env.name}
							</a>
						</Table.Cell>
						<Table.Cell><EnvBadge kind={env.kind} /></Table.Cell>
						<Table.Cell class="text-right tabular-nums">
							{formatNumber(env.variables_count)}
						</Table.Cell>
						{#if withDatabases}
							{@const db = databaseByEnv.get(env.id)}
							<Table.Cell class="hidden sm:table-cell">
								<a
									href={to.database(shell.workspace!.slug, data.projectId, env.name)}
									class="inline-flex items-center gap-2 hover:underline"
								>
									{#if db}
										<StatusBadge view={databaseStatusView(db.status)} />
									{:else}
										<span class="text-[13px] text-gray-11">–</span>
										<span class="sr-only">{m.db_empty({ env: env.name })}</span>
									{/if}
								</a>
							</Table.Cell>
						{/if}
						<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
							<RelativeTime iso={env.created_at} />
						</Table.Cell>
						<Table.Cell class="text-right">
							{#if shell.can('developer')}
								{#if env.kind === 'production'}
									<Button
										variant="ghost"
										size="icon-sm"
										aria-disabled="true"
										aria-label={m.environments_delete_named({ name: env.name })}
										aria-describedby="production-protected"
										data-tooltip={m.environments_production_protected()}
										class="cursor-not-allowed hover:bg-transparent aria-disabled:pointer-events-auto"
										onclick={(event: MouseEvent) => event.preventDefault()}
									>
										<Trash2Icon aria-hidden="true" />
									</Button>
								{:else}
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label={m.environments_delete_named({ name: env.name })}
										onclick={() => {
											removing = env;
											confirmOpen = true;
										}}
									>
										<Trash2Icon aria-hidden="true" />
									</Button>
								{/if}
							{/if}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}

<span id="production-protected" class="sr-only">{m.environments_production_protected()}</span>
<CreateEnvironmentDialog bind:open={creating} projectId={data.projectId} />
<ConfirmDialog
	bind:open={confirmOpen}
	title={m.environments_delete_title({ name: removing?.name ?? '' })}
	description={m.environments_delete_body({ count: removing?.variables_count ?? 0 })}
	confirmLabel={m.action_delete()}
	onConfirm={remove}
/>
