<script lang="ts">
	import { toApiError } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Approval, Environment, Variable } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { consumeQueryFlag } from '#lib/components/common/useQueryFlag.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { approvalActionLabel } from '#lib/features/approvals/actions.js';
	import { approvalsQuery } from '#lib/features/approvals/api.js';
	import Card from '#lib/components/common/Card.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import {
		computeKeys,
		deploymentsQuery,
		restart,
		servicesQuery
	} from '#lib/features/compute/api.js';
	import { lacking, newestNeeds } from '#lib/features/compute/needs.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { onClientReset } from '#lib/features/auth/session.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import VariableSheet, { type VariableDraft } from '#lib/features/variables/VariableSheet.svelte';
	import {
		deleteVariable,
		isPublicKey,
		setVariable,
		variablesQuery
	} from '#lib/features/variables/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import LockIcon from '@lucide/svelte/icons/lock';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import SearchIcon from '@lucide/svelte/icons/search';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { onDestroy } from 'svelte';
	import { toast } from 'svelte-sonner';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const envId = $derived(data.environmentId);
	const env = $derived(shell.environment);
	const variables = createQuery(() => variablesQuery(envId));
	const canWrite = $derived(shell.can('developer'));

	// Pending approvals for this environment (owners/admins can list them).
	const canSeeApprovals = $derived(shell.has('approvals') && shell.can('admin'));
	const approvals = createInfiniteQuery(() => ({
		...approvalsQuery(ws.id, 'pending'),
		enabled: canSeeApprovals
	}));
	/** Approvals this tab created (202), for callers who cannot list approvals. */
	let localPending = $state<Approval[]>([]);
	const pendingByKey = $derived.by(() => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt by $derived, never mutated afterwards
		const map = new Map<string, Approval>();
		const fromServer = approvals.data?.pages.flatMap((p) => p.data) ?? [];
		for (const approval of [...localPending, ...fromServer]) {
			const key = approval.resource.key;
			if (
				key &&
				approval.action.startsWith('variable.') &&
				approval.resource.environment_id === envId &&
				approval.status === 'pending'
			) {
				map.set(key, approval);
			}
		}
		return map;
	});

	let search = $state('');
	const rows = $derived(variables.data ?? []);
	const filtered = $derived(
		search ? rows.filter((v) => v.key.includes(search.trim().toUpperCase())) : rows
	);
	const existingKeys = $derived(new Set(rows.map((v) => v.key)));
	const managedKeys = $derived(new Set(rows.filter((v) => v.managed).map((v) => v.key)));
	const own = $derived(rows.filter((v) => !v.managed));
	const managed = $derived(rows.filter((v) => v.managed && !v.addon));
	/** Read-only as well: they lead to what was added to the project, and go with it. */
	const fromAddons = $derived(rows.filter((v) => v.addon));
	/** Every change to this environment's keys that waits for a yes. */
	const waiting = $derived([...pendingByKey.values()]);

	/** This server builds: a variable can be there for that too, and a repository's example is known. */
	const builds = $derived(shell.has('git'));
	const deployments = createInfiniteQuery(() => ({
		...deploymentsQuery(envId),
		enabled: builds && canWrite
	}));
	const suggested = $derived(
		lacking(newestNeeds(deployments.data?.pages[0]?.data ?? []), rows).variables
	);

	// Whether the services run the values: a key saved is used from the next start.
	const services = createQuery(() => ({
		...servicesQuery(envId),
		enabled: shell.has('compute')
	}));
	/** An add-on's own service takes none of them. */
	const list = $derived((services.data ?? []).filter((one) => !one.addon));
	let restarting = $state(false);
	async function restartStale() {
		const ids = list.filter((one) => one.config_stale).map((one) => one.service_id);
		restarting = true;
		try {
			await restart(envId, ids);
			toast.success(m.compute_restarting({ env: env?.name ?? '' }));
			await queryClient.invalidateQueries({ queryKey: computeKeys.services(envId) });
		} catch (error) {
			toastFailure(error);
		} finally {
			restarting = false;
		}
	}
	const pendingOnly = $derived(
		[...pendingByKey.values()].filter((a) => !existingKeys.has(a.resource.key ?? ''))
	);

	// Editor state. The draft (including the secret value) lives only until it is saved or closed.
	let sheetOpen = $state(false);
	let draft = $state<VariableDraft>({ key: '', value: '', editing: false });
	let sheetError = $state<string>();
	let sheetFields = $state<Record<string, string>>({});

	function openEditor(of?: Variable) {
		draft = { key: of?.key ?? '', value: '', editing: Boolean(of) };
		if (of) draft.build = draft.built = of.build ?? false;
		sheetError = undefined;
		sheetFields = {};
		sheetOpen = true;
	}
	function openSuggested(key: string, example: string) {
		openEditor();
		draft.key = key;
		draft.example = example;
	}

	function dropDraft() {
		draft = { key: '', value: '', editing: false };
	}

	$effect(() => {
		if (!sheetOpen) {
			// Closing the sheet discards whatever was typed.
			const pending = saving;
			if (!pending) dropDraft();
		}
	});
	onDestroy(dropDraft);
	onDestroy(onClientReset(dropDraft));

	consumeQueryFlag('set', () => {
		if (canWrite) openEditor();
	});

	let saving = false;

	async function save(input: VariableDraft) {
		const { key, value, editing, build, built } = input;
		const queryKey = keys.variables(envId);
		await queryClient.cancelQueries({ queryKey });
		const previous = queryClient.getQueryData<Variable[]>(queryKey);
		const optimistic: Variable = {
			key,
			managed: false,
			build: build ?? isPublicKey(key),
			updated_at: new Date().toISOString(),
			updated_by: { type: 'account', id: shell.account.id, name: shell.account.name }
		};
		queryClient.setQueryData<Variable[]>(queryKey, (list = []) =>
			[...list.filter((v) => v.key !== key), optimistic].sort((a, b) => a.key.localeCompare(b.key))
		);
		saving = true;
		sheetOpen = false;
		try {
			const result = await setVariable(envId, key, {
				...(editing && !value ? {} : { value }),
				...(build === built || build === undefined ? {} : { build })
			});
			dropDraft();
			if (result.kind === 'pending') {
				queryClient.setQueryData(queryKey, previous);
				localPending = [...localPending, result.approval];
				toast.info(m.variables_pending({ key }));
			} else {
				toast.success(m.variables_saved({ key }));
				bumpCount();
			}
			void queryClient.invalidateQueries({ queryKey });
		} catch (thrown) {
			queryClient.setQueryData(queryKey, previous);
			const error = toApiError(thrown);
			// Reopen with everything the user typed.
			sheetFields = error.fields;
			sheetError = Object.keys(error.fields).length ? undefined : error.message;
			sheetOpen = true;
		} finally {
			saving = false;
		}
	}

	function bumpCount() {
		void queryClient.invalidateQueries({ queryKey: keys.environments(data.projectId) });
	}

	let removing = $state<string | null>(null);
	let confirmOpen = $state(false);

	async function remove() {
		const key = removing;
		if (!key) return;
		const result = await deleteVariable(envId, key);
		if (result.kind === 'pending') {
			localPending = [...localPending, result.approval];
			toast.info(m.variables_pending({ key }));
			return;
		}
		queryClient.setQueryData<Variable[]>(keys.variables(envId), (list) =>
			list?.filter((v) => v.key !== key)
		);
		queryClient.setQueryData<Environment[]>(keys.environments(data.projectId), (list) =>
			list?.map((e) =>
				e.id === envId ? { ...e, variables_count: Math.max(0, e.variables_count - 1) } : e
			)
		);
		toast.success(m.variables_deleted({ key }));
	}
</script>

<PageHeader title={m.nav_variables()}>
	{#snippet actions()}
		{#if canWrite}
			<Button onclick={() => openEditor()}>{m.variables_add()}</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if variables.isPending}
	<RowsSkeleton rows={6} columns={3} />
{:else if variables.isError}
	<QueryError error={variables.error} retry={() => variables.refetch()} />
{:else if rows.length === 0 && pendingOnly.length === 0 && suggested.length === 0}
	<EmptyState icon="settings" title={m.variables_empty()}>
		{#snippet action()}
			{#if canWrite}
				<Button onclick={() => openEditor()}>{m.variables_add()}</Button>
			{/if}
		{/snippet}
	</EmptyState>
{:else}
	<!-- The keys people set lead; what waits for a yes, and whether the services run the new
	     values, stand in the rail. -->
	<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
		<div class="grid min-w-0 gap-6">
			<Card title={m.nav_variables()} count={formatNumber(own.length)} flush>
				{#snippet actions()}
					{#if own.length > 8}
						<div class="relative w-56">
							<SearchIcon
								class="pointer-events-none absolute top-2 left-2.5 size-4 text-gray-11"
								aria-hidden="true"
							/>
							<Input
								type="search"
								bind:value={search}
								placeholder={m.variables_search()}
								aria-label={m.variables_search()}
								class="h-8 pl-8 font-mono"
								autocomplete="off"
								spellcheck={false}
							/>
						</div>
					{/if}
				{/snippet}
				<ul class="rows" data-testid="variables-list">
					{#each filtered.filter((v) => !v.managed) as variable (variable.key)}
						{@const pending = pendingByKey.get(variable.key)}
						<li class="row min-h-10 gap-3 text-[13px]">
							<span class="min-w-0 flex-1 truncate md:w-72 md:flex-none">
								<code class="font-mono">{variable.key}</code>
								{#if builds && variable.build}
									<span class="ml-2 text-xs text-gray-11">{m.variables_in_builds()}</span>
								{/if}
								{#if pending}
									<a
										href={to.approvals(ws.slug)}
										class="ml-2 inline-flex items-center gap-1 text-xs text-warning-text hover:underline"
									>
										<ClockIcon class="size-3" aria-hidden="true" />{pending.action ===
										'variable.delete'
											? m.approvals_waiting_delete()
											: m.approvals_waiting_change()}
									</a>
								{/if}
							</span>
							<span class="hidden min-w-0 flex-1 truncate text-gray-11 md:block">
								<ActorLabel actor={variable.updated_by} /> ·
								<RelativeTime iso={variable.updated_at} />
							</span>
							<RelativeTime
								iso={variable.updated_at}
								class="shrink-0 text-gray-11 tabular-nums md:hidden"
							/>
							{#if canWrite}
								<span class="flex shrink-0 gap-0.5">
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label={m.variables_edit_named({ key: variable.key })}
										onclick={() => openEditor(variable)}
									>
										<PencilIcon aria-hidden="true" />
									</Button>
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label={m.variables_delete_named({ key: variable.key })}
										onclick={() => {
											removing = variable.key;
											confirmOpen = true;
										}}
									>
										<Trash2Icon aria-hidden="true" />
									</Button>
								</span>
							{/if}
						</li>
					{:else}
						<li class="flex min-h-11 items-center px-5 text-[13px] text-gray-11">
							{search ? m.variables_no_match() : m.variables_empty()}
						</li>
					{/each}
				</ul>
			</Card>

			{#if fromAddons.length > 0}
				<Card title={m.variables_from_addons()} count={formatNumber(fromAddons.length)} flush>
					<ul class="rows" data-testid="variables-addons">
						{#each fromAddons as variable (variable.key)}
							<li class="row min-h-10 gap-3 text-[13px]">
								<code class="min-w-0 flex-1 truncate font-mono">{variable.key}</code>
								{#if env && variable.addon}
									<a
										href={to.addon(ws.slug, data.projectId, env.name, variable.addon.name)}
										class="rounded-sm font-mono text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
									>
										{variable.addon.name}
									</a>
								{/if}
							</li>
						{/each}
					</ul>
				</Card>
			{/if}

			{#if managed.length > 0}
				<Card title={m.variables_managed()} count={formatNumber(managed.length)} flush>
					{#snippet actions()}
						{#if env && shell.has('databases')}
							<a
								href={to.database(ws.slug, data.projectId, env.name)}
								class="rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
							>
								{m.nav_database()}
							</a>
						{/if}
					{/snippet}
					<ul class="rows">
						{#each managed as variable (variable.key)}
							<li class="row min-h-10 gap-3 text-[13px]" data-testid="variable-managed-row">
								<span class="flex min-w-0 flex-1 items-center gap-1.5">
									<code class="truncate font-mono">{variable.key}</code>
									<span class="inline-flex text-gray-11" data-testid="variable-managed">
										<LockIcon class="size-3.5" aria-hidden="true" />
										<span class="sr-only">({m.variables_managed()})</span>
									</span>
								</span>
								<RelativeTime
									iso={variable.updated_at}
									class="w-20 shrink-0 text-right text-gray-11 tabular-nums"
								/>
							</li>
						{/each}
					</ul>
				</Card>
			{/if}
		</div>

		<div class="grid min-w-0 gap-6 empty:hidden">
			{#if waiting.length > 0}
				<Card title={m.approvals_waiting()} count={formatNumber(waiting.length)} flush>
					{#snippet actions()}
						<a
							href={to.approvals(ws.slug)}
							class="rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						>
							{m.nav_approvals()}
						</a>
					{/snippet}
					<ul class="rows">
						{#each waiting as approval (approval.id)}
							<li class="row min-h-11 py-2 text-[13px]">
								<span class="min-w-0 flex-1">
									<span class="flex min-w-0 items-baseline gap-1.5">
										<span class="shrink-0 font-medium">{approvalActionLabel(approval.action)}</span>
										<code class="truncate font-mono">{approval.resource.key}</code>
									</span>
									<span class="block truncate text-gray-11">
										<ActorLabel actor={approval.requested_by} /> ·
										<RelativeTime iso={approval.requested_at} />
									</span>
								</span>
							</li>
						{/each}
					</ul>
				</Card>
			{/if}
			{#if suggested.length > 0}
				<Card title={m.variables_suggested()} count={formatNumber(suggested.length)} flush>
					<ul class="rows" data-testid="variables-suggested">
						{#each suggested as one (one.key)}
							<li class="row min-h-11 gap-3 py-1.5 text-[13px]">
								<span class="min-w-0 flex-1 font-mono">
									<code class="block truncate">{one.key}</code>
									{#if one.example}
										<span class="block truncate text-xs text-gray-11">{one.example}</span>
									{/if}
								</span>
								<Button
									size="sm"
									variant="outline"
									aria-label="{m.action_add()}: {one.key}"
									onclick={() => openSuggested(one.key, one.example)}
								>
									{m.action_add()}
								</Button>
							</li>
						{/each}
					</ul>
				</Card>
			{/if}
			{#if env && shell.has('compute') && list.length > 0}
				{@const stale = list.filter((one) => one.config_stale)}
				<Card title={m.compute_tab_services()} flush>
					{#snippet actions()}
						{#if canWrite && stale.length > 0}
							<Button size="sm" variant="outline" disabled={restarting} onclick={restartStale}>
								{m.compute_restart_all()}
							</Button>
						{/if}
					{/snippet}
					<ul class="rows" data-testid="variables-services">
						{#each list as one (one.service_id)}
							<li class="row min-h-10 gap-3 text-[13px]">
								<code class="min-w-0 flex-1 truncate font-mono">{one.service_name}</code>
								<span class={one.config_stale ? 'text-warning-text' : 'text-gray-11'}>
									{one.config_stale ? m.variables_restart_needed() : m.variables_up_to_date()}
								</span>
							</li>
						{/each}
					</ul>
				</Card>
			{/if}
		</div>
	</div>
{/if}

{#if env}
	<VariableSheet
		bind:open={sheetOpen}
		bind:draft
		{existingKeys}
		{managedKeys}
		environmentName={env.name}
		environmentKind={env.kind}
		{builds}
		error={sheetError}
		fieldErrors={sheetFields}
		onsubmit={save}
	/>
{/if}

<ConfirmDialog
	bind:open={confirmOpen}
	title={m.variables_delete_title({ key: removing ?? '' })}
	description={env?.kind === 'production'
		? m.variables_delete_body_production()
		: m.variables_delete_body()}
	confirmLabel={m.action_delete()}
	onConfirm={remove}
/>
