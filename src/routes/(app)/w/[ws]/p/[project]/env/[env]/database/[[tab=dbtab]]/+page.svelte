<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { hasCode } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { computeKeys, servicesQuery } from '#lib/features/compute/api.js';
	import StaleServices from '#lib/features/compute/StaleServices.svelte';
	import DatabaseFrame from '#lib/features/databases/DatabaseFrame.svelte';
	import DatabaseTab from '#lib/features/databases/DatabaseTab.svelte';
	import GatedButton from '#lib/features/databases/GatedButton.svelte';
	import {
		applyDatabase,
		createDatabase,
		projectDatabasesQuery
	} from '#lib/features/databases/api.js';
	import { roleGate } from '#lib/features/databases/permissions.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const shell = useShell();

	const available = $derived(shell.has('databases'));
	const list = createQuery(() => ({
		...projectDatabasesQuery(data.projectId),
		enabled: available
	}));
	const db = $derived(list.data?.find((item) => item.environment_id === data.environmentId));
	const environment = $derived(shell.environments.find((e) => e.id === data.environmentId));
	const production = $derived(environment?.kind === 'production');
	const envName = $derived(environment?.name ?? '');
	const variablesHref = $derived(to.variables(shell.workspace!.slug, data.projectId, envName));
	// An app that was running before its database knows the address from its next start on.
	const services = createQuery(() => ({
		...servicesQuery(data.environmentId),
		enabled: shell.has('compute') && db?.status === 'ready' && !page.params.tab
	}));

	let creating = $state(false);
	async function create() {
		creating = true;
		try {
			const result = await createDatabase(data.environmentId);
			if (result.kind === 'pending') {
				toast.info(m.db_change_pending());
				return;
			}
			applyDatabase(result.value);
			toast.success(m.db_creating_toast({ env: envName }));
			void queryClient.invalidateQueries({ queryKey: keys.variables(data.environmentId) });
			void queryClient.invalidateQueries({ queryKey: keys.environments(data.projectId) });
			void queryClient.invalidateQueries({ queryKey: computeKeys.services(data.environmentId) });
		} catch (error) {
			// An add-on has the name that the database's address would have: nothing is written over.
			if (hasCode(error, 'conflict'))
				toast.error(m.db_create_addon(), {
					action: { label: m.nav_variables(), onClick: () => void goto(variablesHref) }
				});
			else toastFailure(error);
			void list.refetch();
		} finally {
			creating = false;
		}
	}
</script>

{#if !available}
	<PillarUnavailable name={m.nav_database()} />
{:else}
	<DatabaseFrame
		{db}
		pending={list.isPending}
		error={list.error}
		retry={() => list.refetch()}
		scope={{
			production,
			label: envName,
			envName,
			variablesHref,
			base: to.database(shell.workspace!.slug, data.projectId, envName)
		}}
	>
		{#snippet empty()}
			<EmptyState icon="database" title={m.db_empty({ env: envName })}>
				{#snippet action()}
					<GatedButton
						gate={roleGate(shell.role, 'create', production)}
						variant="default"
						size="default"
						disabled={creating}
						onclick={create}
					>
						{creating ? m.state_working() : m.db_create()}
					</GatedButton>
				{/snippet}
			</EmptyState>
		{/snippet}
		{#if db?.status === 'ready' && !page.params.tab && services.data}
			<StaleServices
				environmentId={data.environmentId}
				environmentName={envName}
				services={services.data}
				text={m.db_app_restart()}
				apart
			/>
		{/if}
		<DatabaseTab tab={page.params.tab} />
	</DatabaseFrame>
{/if}
