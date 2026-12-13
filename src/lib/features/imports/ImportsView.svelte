<script lang="ts">
	import { goto } from '$app/navigation';
	import { notOnServer } from '#lib/api/errors.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import WaitingForBackend from '#lib/components/common/WaitingForBackend.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import { importsQuery, type Import } from './api';
	import StartImportForm from './StartImportForm.svelte';
	import { isOpen, stateView } from './status';

	/** The project's imports: the open one, a way to start one, and the earlier ones. */
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const list = createQuery(() => importsQuery(project.id));
	const items = $derived(list.data?.data ?? []);
	const open = $derived(items.find((i) => isOpen(i.state)));
	const earlier = $derived(items.filter((i) => i !== open));
	const href = (item: Import) => to.projectImport(ws.slug, project.id, item.id);
	const sourcesLabel = (item: Import) =>
		item.sources.map((s) => (s === 'supabase' ? 'Supabase' : 'Vercel')).join(' + ');
</script>

<PageHeader title={m.nav_imports()}>
	{#snippet meta()}
		<span class="max-w-prose">{m.import_page_lead()}</span>
	{/snippet}
</PageHeader>

{#if list.isPending}
	<div class="grid gap-4" aria-busy="true">
		<Skeleton class="h-64 rounded-xl" />
	</div>
{:else if list.isError}
	{#if notOnServer(list.error)}
		<WaitingForBackend name={m.nav_imports()} />
	{:else}
		<QueryError error={list.error} retry={() => list.refetch()} />
	{/if}
{:else}
	<div class="grid grid-cols-[minmax(0,1fr)] gap-8">
		{#if open}
			<section aria-labelledby="import-open" class="grid gap-3 card p-5">
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
					<h2 id="import-open" class="text-base font-semibold">{m.import_open_title()}</h2>
					<StatusBadge view={stateView(open.state)} />
				</div>
				<p class="max-w-prose text-sm text-gray-11">
					{open.state === 'awaiting_approval'
						? m.import_open_awaiting()
						: open.state === 'ready'
							? m.import_open_ready()
							: m.import_open_running()}
				</p>
				<div>
					<Button href={href(open)}>
						{m.import_open_view()}
						<ArrowRightIcon aria-hidden="true" />
					</Button>
				</div>
			</section>
		{:else if shell.can('developer')}
			<StartImportForm projectId={project.id} onstarted={(item) => goto(href(item))} />
		{:else}
			<p class="hollow px-4 py-6 text-center text-sm text-gray-11">
				{m.import_developer_only()}
			</p>
		{/if}

		{#if earlier.length > 0}
			<section aria-labelledby="import-earlier" class="grid gap-3">
				<h2 id="import-earlier" class="text-base font-semibold">{m.import_earlier()}</h2>
				<ul class="divide-y divide-line card" aria-labelledby="import-earlier">
					{#each earlier as item (item.id)}
						<li>
							<a
								class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm outline-none hover:bg-gray-2 focus-visible:bg-gray-2"
								href={href(item)}
							>
								<span class="font-medium">{sourcesLabel(item)}</span>
								<StatusBadge view={stateView(item.state)} />
								<span class="ml-auto flex items-center gap-1.5 text-[13px] text-gray-11">
									<ActorLabel actor={item.created_by} />
									<span aria-hidden="true">·</span>
									<RelativeTime iso={item.created_at} />
								</span>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	</div>
{/if}
