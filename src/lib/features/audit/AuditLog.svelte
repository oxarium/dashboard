<script lang="ts">
	import type { AuditFilters } from '#lib/api/keys.js';
	import type { Project } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import VirtualList from '#lib/components/common/VirtualList.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';
	import {
		ACTION_FILTERS,
		FLEET_ACTION_FILTERS,
		actionLabel,
		auditAgent,
		auditDetail,
		auditReason
	} from './actions';
	import { auditLogQuery, type AuditScope } from './api';

	/**
	 * The audit log, for a workspace (`/workspaces/{id}/audit`) or for the instance
	 * (`/admin/audit`: fleet and operators). Same rows, filters that fit the scope.
	 */
	let {
		scope,
		projects = []
	}: {
		scope: AuditScope;
		projects?: Project[];
	} = $props();

	const shell = useShell();
	const workspace = $derived(scope.kind === 'workspace');
	let action = $state('');
	let actorType = $state('');
	let projectId = $state('');
	const filters = $derived<AuditFilters>({
		...(action ? { action } : {}),
		...(actorType ? { actorType: actorType as AuditFilters['actorType'] } : {}),
		...(projectId ? { projectId } : {})
	});
	const filtered = $derived(Boolean(action || actorType || projectId));

	const events = createInfiniteQuery(() => ({
		...auditLogQuery(scope, filters),
		placeholderData: keepPreviousData
	}));
	const list = $derived(events.data?.pages.flatMap((p) => p.data) ?? []);
	const projectNames = $derived(new Map(projects.map((p) => [p.id, p.name])));

	const actionFilters = $derived(workspace ? ACTION_FILTERS : FLEET_ACTION_FILTERS);
	const actorTypes = [
		{ value: 'account', label: m.audit_actor_account },
		{ value: 'token', label: m.audit_actor_token },
		{ value: 'system', label: m.actor_system }
	];

	const actionText = $derived(
		actionFilters.find((f) => f.value === action)?.label() ?? m.audit_all_actions()
	);
	const actorText = $derived(
		actorTypes.find((f) => f.value === actorType)?.label() ?? m.audit_all_actors()
	);
	const projectText = $derived(projectNames.get(projectId) ?? m.tokens_all_projects());

	function loadMore() {
		if (events.hasNextPage && !events.isFetchingNextPage) void events.fetchNextPage();
	}
</script>

{#if events.isError && list.length === 0}
	<QueryError error={events.error} retry={() => events.refetch()} />
{:else}
	<Card title={m.audit_events_card()} flush>
		{#snippet toolbar()}
			<Select.Root type="single" value={action} onValueChange={(value) => (action = value)}>
				<Select.Trigger size="sm" aria-label={m.audit_filter_action()} class="min-w-36">
					{actionText}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label={m.audit_all_actions()}>{m.audit_all_actions()}</Select.Item>
					{#each actionFilters as option (option.value)}
						<Select.Item value={option.value} label={option.label()}>{option.label()}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			{#if workspace}
				<Select.Root type="single" value={actorType} onValueChange={(value) => (actorType = value)}>
					<Select.Trigger size="sm" aria-label={m.audit_filter_actor()} class="min-w-32">
						{actorText}
					</Select.Trigger>
					<Select.Content>
						<Select.Item value="" label={m.audit_all_actors()}>{m.audit_all_actors()}</Select.Item>
						{#each actorTypes as option (option.value)}
							<Select.Item value={option.value} label={option.label()}>
								{option.label()}
							</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			{/if}
			{#if workspace && projects.length > 0}
				<Select.Root type="single" value={projectId} onValueChange={(value) => (projectId = value)}>
					<Select.Trigger size="sm" aria-label={m.audit_filter_project()} class="min-w-36">
						{projectText}
					</Select.Trigger>
					<Select.Content>
						<Select.Item value="" label={m.tokens_all_projects()}>
							{m.tokens_all_projects()}
						</Select.Item>
						{#each projects as project (project.id)}
							<Select.Item value={project.id} label={project.name}>{project.name}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			{/if}
			{#if filtered}
				<Button
					variant="ghost"
					size="sm"
					onclick={() => {
						action = '';
						actorType = '';
						projectId = '';
					}}
				>
					{m.audit_clear_filters()}
				</Button>
			{/if}
		{/snippet}
		{#if events.isPending}
			<div class="px-5"><RowsSkeleton rows={10} columns={4} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState
					icon="scroll-text"
					title={filtered ? m.audit_empty_filtered() : m.audit_empty()}
				/>
			</div>
		{:else}
			<div aria-busy={events.isPlaceholderData}>
				<div
					class="hidden h-10 items-center gap-4 border-b border-line bg-gray-2 px-5 text-[13px] font-medium text-gray-11 md:flex"
				>
					<span class="w-32 shrink-0">{m.audit_col_time()}</span>
					<span class="w-44 shrink-0">{m.audit_col_actor()}</span>
					<span class="flex-1">{m.audit_col_action()}</span>
					{#if workspace}
						<span class="w-40 shrink-0 text-right">{m.audit_col_project()}</span>
					{/if}
				</div>
				<VirtualList
					items={list}
					rowHeight={44}
					key={(event) => event.id}
					label={m.nav_audit()}
					onend={loadMore}
					class="h-[min(70dvh,calc(100dvh-16rem))]"
				>
					{#snippet row(event)}
						{@const detail = auditDetail(event, shell.cloud)}
						{@const reason = auditReason(event)}
						{@const agent = auditAgent(event)}
						<div class="flex h-full items-center gap-4 border-b border-line px-5 text-[13px]">
							<span class="w-20 shrink-0 text-gray-11 md:w-32">
								<RelativeTime iso={event.occurred_at} />
							</span>
							<span class="hidden w-44 shrink-0 md:block"><ActorLabel actor={event.actor} /></span>
							<!-- On a phone what it was done to is under the action; the row keeps its height. -->
							<span
								class="flex min-w-0 flex-1 items-baseline gap-2 max-sm:flex-col max-sm:items-start max-sm:gap-0 max-sm:leading-tight"
							>
								<span class="shrink-0 max-sm:max-w-full max-sm:truncate">
									{actionLabel(event.action)}
								</span>
								{#if event.resource?.name}
									<span
										class="max-w-full truncate font-mono text-[12.5px] text-gray-11"
										data-tooltip={event.resource.name}
									>
										{event.resource.name}
									</span>
								{/if}
								{#if detail}
									<span class="hidden shrink-0 text-gray-11 lg:inline">{detail}</span>
								{/if}
								{#if reason}
									<!-- Truncated; the full text shows on hover or keyboard focus (TooltipLayer). -->
									<button
										type="button"
										class="hidden min-w-0 cursor-default truncate rounded-sm text-left text-gray-11 outline-none focus-visible:ring-2 focus-visible:ring-ring md:inline"
										data-tooltip={reason}
									>
										<span class="sr-only">{m.change_reason()}:</span>“{reason}”
									</button>
								{/if}
								{#if agent}
									<!-- What the caller says about itself; the prompt, when given, on hover or focus. -->
									<button
										type="button"
										class="hidden min-w-0 shrink-0 cursor-default truncate rounded-sm text-left text-gray-11 outline-none focus-visible:ring-2 focus-visible:ring-ring lg:inline"
										data-tooltip={agent.prompt
											? `${m.audit_prompt()} (${m.audit_self_reported()}): ${agent.prompt}`
											: undefined}
									>
										{m.audit_agent()}
										{agent.name ?? ''} ({m.audit_self_reported()})
									</button>
								{/if}
							</span>
							{#if workspace}
								<span class="hidden w-40 shrink-0 truncate text-right text-gray-11 md:block">
									{event.project_id ? (projectNames.get(event.project_id) ?? '') : ''}
								</span>
							{/if}
						</div>
					{/snippet}
					{#snippet footer()}
						{#if events.isFetchingNextPage}
							<p class="py-3 text-center text-sm text-gray-11">{m.state_loading()}</p>
						{:else if events.isError}
							<div class="px-5 py-3"><QueryError error={events.error} retry={loadMore} /></div>
						{/if}
					{/snippet}
				</VirtualList>
			</div>
		{/if}
	</Card>
{/if}
