<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import SearchBox from '#lib/features/admin/SearchBox.svelte';
	import { adminProjectsQuery, type ProjectFilters } from '#lib/features/admin/api.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';

	const params = $derived(page.url.searchParams);
	const q = $derived(params.get('q') ?? '');
	const state = $derived(params.get('state') === 'suspended' ? 'suspended' : undefined);
	const filters = $derived<ProjectFilters>({
		...(q ? { q } : {}),
		...(state ? { suspended: true } : {})
	});
	const filtered = $derived(Boolean(q || state));

	const projects = createInfiniteQuery(() => ({
		...adminProjectsQuery(filters),
		placeholderData: keepPreviousData
	}));
	const list = $derived(projects.data?.pages.flatMap((p) => p.data) ?? []);

	function setState(value: string) {
		const query: Record<string, string> = q ? { q } : {};
		if (value) query.state = value;
		void goto(withQuery(to.adminProjects(), query), { replace: true, reset: false });
	}
</script>

<PageHeader title={m.nav_projects()} />

<div class="mb-3 flex flex-wrap items-center gap-2">
	<SearchBox label={m.admin_search_projects()} path={to.adminProjects()} />
	<Select.Root type="single" value={state ?? ''} onValueChange={setState}>
		<Select.Trigger size="sm" aria-label={m.admin_filter_state()} class="min-w-32">
			{state ? m.admin_state_suspended() : m.admin_all_states()}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="" label={m.admin_all_states()}>{m.admin_all_states()}</Select.Item>
			<Select.Item value="suspended" label={m.admin_state_suspended()}>
				{m.admin_state_suspended()}
			</Select.Item>
		</Select.Content>
	</Select.Root>
	{#if filtered}
		<Button variant="ghost" size="sm" href={to.adminProjects()} data-sveltekit-replacestate>
			{m.audit_clear_filters()}
		</Button>
	{/if}
</div>

{#if projects.isError && !projects.data}
	<QueryError error={projects.error} retry={() => projects.refetch()} />
{:else}
	<Card
		title={m.nav_projects()}
		count={projects.data && !projects.hasNextPage ? formatNumber(list.length) : undefined}
		flush
	>
		{#if projects.isPending}
			<div class="px-5"><RowsSkeleton rows={8} columns={5} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState
					icon="folders"
					title={filtered ? m.admin_empty_filtered() : m.admin_projects_empty()}
				/>
			</div>
		{:else}
			<div class="overflow-x-auto" aria-busy={projects.isPlaceholderData}>
				<Table.Root class={IN_CARD}>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>{m.field_name()}</Table.Head>
							<Table.Head>{m.field_workspace()}</Table.Head>
							<Table.Head class="hidden text-right md:table-cell">
								{m.admin_col_services()}
							</Table.Head>
							<Table.Head class="hidden text-right md:table-cell">{m.nav_databases()}</Table.Head>
							<Table.Head class="hidden text-right lg:table-cell">{m.field_created()}</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each list as project (project.id)}
							<Table.Row>
								<Table.Cell class="max-w-72">
									<a
										href={to.adminProject(project.id)}
										class="flex items-center gap-2 hover:underline"
									>
										<span class="truncate font-medium">{project.name}</span>
										{#if project.suspended_at}
											<StatePill tone="broken">{m.admin_state_suspended()}</StatePill>
										{/if}
									</a>
									<span class="block font-mono text-xs text-gray-11">{project.ref}</span>
								</Table.Cell>
								<Table.Cell class="max-w-56 truncate">
									<a href={to.adminWorkspace(project.workspace.id)} class="hover:underline">
										{project.workspace.name}
									</a>
								</Table.Cell>
								<Table.Cell class="hidden text-right tabular-nums md:table-cell">
									{project.services}
								</Table.Cell>
								<Table.Cell class="hidden text-right tabular-nums md:table-cell">
									{project.databases}
								</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 lg:table-cell">
									<RelativeTime iso={project.created_at} />
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
			{#if projects.hasNextPage}
				<div class="flex justify-center border-t border-line px-5 py-3">
					<Button
						variant="outline"
						size="sm"
						disabled={projects.isFetchingNextPage}
						onclick={() => projects.fetchNextPage()}
					>
						{m.action_load_more()}
					</Button>
				</div>
			{/if}
		{/if}
	</Card>
{/if}
