<script lang="ts">
	import { goto } from '$app/navigation';
	import { notOnServer } from '#lib/api/errors.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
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

<PageHeader title={m.nav_imports()} />

{#if list.isPending}
	<div class="grid gap-4" aria-busy="true">
		<Skeleton class="h-64" />
	</div>
{:else if list.isError}
	{#if notOnServer(list.error)}
		<WaitingForBackend name={m.nav_imports()} />
	{:else}
		<QueryError error={list.error} retry={() => list.refetch()} />
	{/if}
{:else}
	<div class="grid grid-cols-[minmax(0,1fr)] gap-6">
		{#if open}
			<Card title={m.import_open_title()}>
				{#snippet actions()}<StatusBadge view={stateView(open.state)} />{/snippet}
				<div class="grid gap-4">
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
				</div>
			</Card>
		{:else if shell.can('developer')}
			<StartImportForm projectId={project.id} onstarted={(item) => goto(href(item))} />
		{:else}
			<EmptyState title={m.import_developer_only()} />
		{/if}

		{#if earlier.length > 0}
			<Card title={m.import_earlier()} flush>
				<ul class="rows" aria-label={m.import_earlier()}>
					{#each earlier as item (item.id)}
						<li>
							<a
								class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm outline-none hover:underline focus-visible:underline"
								href={href(item)}
							>
								<span class="font-medium">{sourcesLabel(item)}</span>
								<StatusBadge view={stateView(item.state)} />
								<span class="ml-auto flex items-center gap-1.5 text-[13px] text-gray-11">
									<ActorLabel actor={item.created_by} />
									<RelativeTime iso={item.created_at} />
								</span>
							</a>
						</li>
					{/each}
				</ul>
			</Card>
		{/if}
	</div>
{/if}
