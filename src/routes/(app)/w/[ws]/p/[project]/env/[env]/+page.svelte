<script lang="ts">
	import { toApiError } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Approval, Environment, Variable } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import EnvBadge from '#lib/components/common/EnvBadge.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { consumeQueryFlag } from '#lib/components/common/useQueryFlag.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { approvalsQuery } from '#lib/features/approvals/api.js';
	import { onClientReset } from '#lib/features/auth/session.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import VariableSheet, { type VariableDraft } from '#lib/features/variables/VariableSheet.svelte';
	import { deleteVariable, setVariable, variablesQuery } from '#lib/features/variables/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import DatabaseIcon from '@lucide/svelte/icons/database';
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
	const pendingOnly = $derived(
		[...pendingByKey.values()].filter((a) => !existingKeys.has(a.resource.key ?? ''))
	);

	// Editor state. The draft (including the secret value) lives only until it is saved or closed.
	let sheetOpen = $state(false);
	let draft = $state<VariableDraft>({ key: '', value: '', editing: false });
	let sheetError = $state<string>();
	let sheetFields = $state<Record<string, string>>({});

	function openEditor(key = '') {
		draft = { key, value: '', editing: Boolean(key) };
		sheetError = undefined;
		sheetFields = {};
		sheetOpen = true;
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
		const key = input.key;
		const value = input.value;
		const queryKey = keys.variables(envId);
		await queryClient.cancelQueries({ queryKey });
		const previous = queryClient.getQueryData<Variable[]>(queryKey);
		const optimistic: Variable = {
			key,
			managed: false,
			updated_at: new Date().toISOString(),
			updated_by: { type: 'account', id: shell.account.id, name: shell.account.name }
		};
		queryClient.setQueryData<Variable[]>(queryKey, (list = []) =>
			[...list.filter((v) => v.key !== key), optimistic].sort((a, b) => a.key.localeCompare(b.key))
		);
		saving = true;
		sheetOpen = false;
		try {
			const result = await setVariable(envId, key, value);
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
	{#snippet badge()}
		{#if env}
			<span class="font-mono text-sm text-gray-11">{env.name}</span>
			<EnvBadge kind={env.kind} />
		{/if}
	{/snippet}
	{#snippet actions()}
		{#if env && shell.has('databases')}
			<Button variant="outline" href={to.database(ws.slug, data.projectId, env.name)}>
				<DatabaseIcon aria-hidden="true" />
				{m.nav_database()}
			</Button>
		{/if}
		{#if canWrite}
			<Button onclick={() => openEditor()}>{m.variables_add()}</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if variables.isPending}
	<RowsSkeleton rows={6} columns={3} />
{:else if variables.isError}
	<QueryError error={variables.error} retry={() => variables.refetch()} />
{:else if rows.length === 0 && pendingOnly.length === 0}
	<EmptyState title={m.variables_empty()}>
		{#snippet action()}
			{#if canWrite}
				<Button onclick={() => openEditor()}>{m.variables_add()}</Button>
			{/if}
		{/snippet}
	</EmptyState>
{:else}
	{#if rows.length > 8}
		<div class="relative mb-3 max-w-xs">
			<SearchIcon
				class="pointer-events-none absolute top-2 left-2.5 size-4 text-gray-11"
				aria-hidden="true"
			/>
			<Input
				type="search"
				bind:value={search}
				placeholder={m.variables_search()}
				aria-label={m.variables_search()}
				class="pl-8 font-mono"
				autocomplete="off"
				spellcheck={false}
			/>
		</div>
	{/if}
	<div class="overflow-hidden rounded-xl border bg-surface">
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head>{m.field_key()}</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.field_updated_by()}</Table.Head>
					<Table.Head class="w-36 text-right">{m.field_updated()}</Table.Head>
					{#if canWrite}
						<Table.Head class="w-24"><span class="sr-only">{m.field_actions()}</span></Table.Head>
					{/if}
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each pendingOnly as approval (approval.id)}
					<Table.Row class="bg-warning-subtle/40">
						<Table.Cell class="font-mono text-[13px]">{approval.resource.key}</Table.Cell>
						<Table.Cell class="hidden md:table-cell">
							<ActorLabel actor={approval.requested_by} />
						</Table.Cell>
						<Table.Cell class="text-right">
							<a
								href={to.approvals(ws.slug)}
								class="inline-flex items-center gap-1 text-sm text-warning-text hover:underline"
							>
								<ClockIcon class="size-3.5" aria-hidden="true" />{m.approvals_waiting()}
							</a>
						</Table.Cell>
						{#if canWrite}<Table.Cell></Table.Cell>{/if}
					</Table.Row>
				{/each}
				{#each filtered as variable (variable.key)}
					{@const pending = pendingByKey.get(variable.key)}
					<Table.Row class="group">
						<Table.Cell class="max-w-0 truncate font-mono text-[13px]">
							{variable.key}
							{#if variable.managed}
								<span
									class="ml-1.5 inline-flex align-[-2px] text-gray-11"
									data-tooltip={m.variables_managed_hint()}
									data-testid="variable-managed"
								>
									<LockIcon class="size-3.5" aria-hidden="true" />
									<span class="sr-only">({m.variables_managed()})</span>
								</span>
							{/if}
							{#if pending}
								<a
									href={to.approvals(ws.slug)}
									class="ml-2 inline-flex items-center gap-1 font-sans text-xs text-warning-text hover:underline"
								>
									<ClockIcon class="size-3" aria-hidden="true" />{pending.action ===
									'variable.delete'
										? m.approvals_waiting_delete()
										: m.approvals_waiting_change()}
								</a>
							{/if}
						</Table.Cell>
						<Table.Cell class="hidden md:table-cell">
							<ActorLabel actor={variable.updated_by} />
						</Table.Cell>
						<Table.Cell class="text-right text-gray-11">
							<RelativeTime iso={variable.updated_at} />
						</Table.Cell>
						{#if canWrite}
							<Table.Cell class="text-right">
								{#if !variable.managed}
									<div class="flex justify-end gap-0.5">
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label={m.variables_edit_named({ key: variable.key })}
											onclick={() => openEditor(variable.key)}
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
									</div>
								{/if}
							</Table.Cell>
						{/if}
					</Table.Row>
				{:else}
					{#if search}
						<Table.Row class="hover:bg-transparent">
							<Table.Cell colspan={4} class="py-6 text-center text-gray-11">
								{m.variables_no_match()}
							</Table.Cell>
						</Table.Row>
					{/if}
				{/each}
			</Table.Body>
		</Table.Root>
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
