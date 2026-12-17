<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Project } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Inspector from '#lib/components/common/Inspector.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import { createInfiniteQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { acknowledgeAlert, alertKeys, alertsQuery, type Alert } from './api';
	import { RULE, alertStatusView } from './labels';

	/** What fired in the workspace: what still fires first, then the newest. */
	let {
		workspaceId,
		workspace,
		projects
	}: { workspaceId: string; workspace: string; projects: Project[] } = $props();

	const shell = useShell();
	const alerts = createInfiniteQuery(() => alertsQuery(workspaceId));
	const list = $derived(alerts.data?.pages.flatMap((page) => page.data) ?? []);
	const projectOf = (alert: Alert) => projects.find((p) => p.id === alert.target.project_id);

	// The open alert is in the address: it survives a reload and can be shared.
	const here = $derived(page.url.pathname as ResolvedPathname);
	const openId = $derived(page.url.searchParams.get('open'));
	const opened = $derived(openId === null ? undefined : list.find((alert) => alert.id === openId));
	const close = () => goto(here, { reset: false });

	/** What the rule measured, as the server recorded it. */
	const details = (alert: Alert) =>
		Object.entries(alert.details ?? {})
			.filter(([, value]) => value !== null && typeof value !== 'object')
			.map(([name, value]): [string, string] => [
				name,
				typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value)
					? dateTime(value)
					: String(value)
			]);
	// Only a ledger that does not add up waits for a person; everything else resolves by itself.
	const closable = (alert: Alert) =>
		alert.status === 'firing' && alert.rule === 'ledger_integrity_failed' && shell.can('admin');

	let acknowledging = $state(false);
	async function acknowledge(alert: Alert) {
		acknowledging = true;
		try {
			await acknowledgeAlert(workspaceId, alert.id);
			await queryClient.invalidateQueries({ queryKey: alertKeys.all(workspaceId) });
			void queryClient.invalidateQueries({ queryKey: keys.summary(workspaceId) });
			toast.success(m.alert_acknowledged());
		} catch (error) {
			toastFailure(error);
		} finally {
			acknowledging = false;
		}
	}
</script>

{#if alerts.isPending}
	<RowsSkeleton rows={4} columns={3} />
{:else if alerts.isError}
	<QueryError error={alerts.error} retry={() => alerts.refetch()} />
{:else}
	<Card title={m.alert_tab_fired()} flush class="max-w-4xl">
		{#if list.length === 0}
			<div class="px-5 py-2"><EmptyState icon="bell" title={m.alert_empty()} /></div>
		{:else}
			<ul class="rows text-sm" data-testid="alerts">
				{#each list as alert (alert.id)}
					{@const project = projectOf(alert)}
					<li class="row flex-wrap gap-x-6 gap-y-0.5 py-2">
						<a
							href={withQuery(here, { open: alert.id })}
							data-row
							data-sveltekit-reset="false"
							data-tooltip={alert.summary}
							aria-current={alert.id === openId ? 'true' : undefined}
							class={cn(
								'min-w-0 flex-1 rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring max-sm:basis-full sm:truncate',
								alert.status === 'firing' ? 'font-medium' : 'text-gray-11'
							)}
						>
							{alert.summary}
						</a>
						<StatusBadge view={alertStatusView(alert)} class="sm:w-24" />
						{#if project}
							<span class="truncate text-gray-11 sm:w-36">{project.name}</span>
						{/if}
						<RelativeTime
							iso={alert.started_at}
							class="ml-auto text-gray-11 sm:ml-0 sm:w-24 sm:text-right"
						/>
					</li>
				{/each}
			</ul>
		{/if}
	</Card>
	{#if alerts.hasNextPage}
		<div class="mt-3">
			<Button
				variant="outline"
				size="sm"
				disabled={alerts.isFetchingNextPage}
				onclick={() => alerts.fetchNextPage()}
			>
				{m.action_load_more()}
			</Button>
		</div>
	{/if}
{/if}

{#if opened}
	{@const project = projectOf(opened)}
	{#snippet acknowledgeBar()}
		<Button disabled={acknowledging} onclick={() => acknowledge(opened)}>
			{m.alert_acknowledge()}
		</Button>
	{/snippet}
	<Inspector
		title={RULE[opened.rule]()}
		onclose={close}
		{...closable(opened) ? { footer: acknowledgeBar } : {}}
	>
		<div class="grid gap-5">
			<p class="text-sm">{opened.summary}</p>
			<dl class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 text-sm">
				<dt class="text-[13px] text-gray-11">{m.field_status()}</dt>
				<dd><StatusBadge view={alertStatusView(opened)} /></dd>
				{#if project}
					<dt class="text-[13px] text-gray-11">{m.field_project()}</dt>
					<dd class="truncate">
						<a
							href={to.project(workspace, project.id)}
							class="rounded-sm underline underline-offset-4 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring"
						>
							{project.name}
						</a>
					</dd>
				{:else if opened.target.type === 'ledger'}
					<dt class="text-[13px] text-gray-11">{m.alert_ledger()}</dt>
					<dd class="truncate">
						<a
							href={to.ledger(workspace, opened.target.name)}
							class="rounded-sm font-mono text-[13px] underline underline-offset-4 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring"
						>
							{opened.target.name}
						</a>
					</dd>
				{/if}
				<dt class="text-[13px] text-gray-11">{m.field_started()}</dt>
				<dd>{dateTime(opened.started_at)}</dd>
				{#if opened.resolved_at}
					<dt class="text-[13px] text-gray-11">{m.alert_resolved()}</dt>
					<dd>{dateTime(opened.resolved_at)}</dd>
				{/if}
			</dl>
			{#if details(opened).length > 0}
				<dl
					class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 border-t border-line pt-4 font-mono text-[13px]"
				>
					{#each details(opened) as [name, value] (name)}
						<dt class="truncate text-gray-11">{name}</dt>
						<dd class="break-words">{value}</dd>
					{/each}
				</dl>
			{/if}
		</div>
	</Inspector>
{/if}
