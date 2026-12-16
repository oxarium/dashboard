<script lang="ts">
	import { page } from '$app/state';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import ComputeTable from '#lib/features/admin/ComputeTable.svelte';
	import ReasonDialog from '#lib/features/admin/ReasonDialog.svelte';
	import { adminProjectQuery, resumeProject, suspendProject } from '#lib/features/admin/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	const id = $derived(page.params.project ?? '');
	const query = createQuery(() => adminProjectQuery(id));
	const project = $derived(query.data);

	let suspending = $state(false);
	let resuming = $state(false);
</script>

<PageHeader
	title={project?.name ?? m.nav_projects()}
	back={{ href: to.adminProjects(), label: m.nav_projects() }}
>
	{#snippet badge()}
		{#if project?.suspended_at}
			<StatePill tone="broken">{m.admin_state_suspended()}</StatePill>
		{/if}
	{/snippet}
</PageHeader>

{#if query.isPending}
	<RowsSkeleton rows={6} columns={3} />
{:else if query.isError}
	<QueryError error={query.error} retry={() => query.refetch()} />
{:else if project}
	<div class="grid max-w-5xl gap-4">
		<Card title={m.admin_project_card()}>
			<dl class="grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 text-sm">
				<dt class="text-gray-11">{m.field_ref()}</dt>
				<dd class="font-mono">{project.ref}</dd>
				<dt class="text-gray-11">{m.field_workspace()}</dt>
				<dd>
					<a href={to.adminWorkspace(project.workspace.id)} class="hover:underline">
						{project.workspace.name}
					</a>
				</dd>
				<dt class="text-gray-11">{m.field_created()}</dt>
				<dd><RelativeTime iso={project.created_at} /></dd>
				{#if project.suspended_at}
					<dt class="text-gray-11">{m.admin_suspended_at()}</dt>
					<dd><RelativeTime iso={project.suspended_at} /></dd>
				{/if}
			</dl>
		</Card>

		<Card title={m.admin_environments_card()} flush>
			<ul class="divide-y divide-line">
				{#each project.environments_list as env (env.id)}
					<li class="flex h-10 items-center justify-between gap-3 px-4 text-sm">
						<span class="truncate font-medium">{env.name}</span>
						{#if env.suspended_at}
							<StatePill tone="broken">{m.admin_state_suspended()}</StatePill>
						{/if}
					</li>
				{/each}
			</ul>
		</Card>

		<Card title={m.admin_compute_card()} flush>
			{#if project.compute.length === 0}
				<div class="p-4"><EmptyState icon="container" title={m.admin_compute_empty()} /></div>
			{:else}
				<div class="px-4"><ComputeTable rows={project.compute} project={false} /></div>
			{/if}
		</Card>

		<Card title={m.admin_danger_card()} danger>
			<div class="flex items-center justify-between gap-4 text-sm">
				<span>
					{project.suspended_at ? m.admin_project_resume_what() : m.admin_project_suspend_what()}
				</span>
				{#if project.suspended_at}
					<Button variant="outline" size="sm" onclick={() => (resuming = true)}>
						{m.admin_resume()}
					</Button>
				{:else}
					<Button variant="destructive" size="sm" onclick={() => (suspending = true)}>
						{m.admin_suspend()}
					</Button>
				{/if}
			</div>
		</Card>
	</div>

	<ReasonDialog
		bind:open={suspending}
		title={m.admin_project_suspend_title({ name: project.name })}
		description={m.admin_project_suspend_what()}
		name={project.ref}
		confirmLabel={m.admin_suspend()}
		onConfirm={async (reason) => {
			await suspendProject(project, reason);
			toast.success(m.admin_project_suspended({ name: project.name }));
		}}
	/>
	<ReasonDialog
		bind:open={resuming}
		title={m.admin_project_resume_title({ name: project.name })}
		description={m.admin_project_resume_what()}
		tone="default"
		confirmLabel={m.admin_resume()}
		onConfirm={async (reason) => {
			await resumeProject(project, reason);
			toast.success(m.admin_project_resumed({ name: project.name }));
		}}
	/>
{/if}
