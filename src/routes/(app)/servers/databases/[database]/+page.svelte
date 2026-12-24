<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { dbKeys } from '#lib/features/databases/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { DatabaseTier } from '#lib/api/types.js';
	import { DATABASE_TIERS } from '#lib/features/databases/constants.js';
	import FormError from '#lib/components/common/FormError.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import MoveDialog from '#lib/features/databases/MoveDialog.svelte';
	import PlannedMaintenance from '#lib/features/databases/PlannedMaintenance.svelte';
	import { windowLabel } from '#lib/features/databases/maintenance.js';
	import { adminDatabaseQuery, adminUpdateDatabase } from '#lib/features/databases/api.js';
	import {
		backupModeLabel,
		backupsOff,
		databaseStatusView,
		isLocked,
		progressText,
		statusMessageText,
		tierLabel
	} from '#lib/features/databases/status.js';
	import Meter from '#lib/features/fleet/Meter.svelte';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { nodeQuery, nodesQuery } from '#lib/features/fleet/api.js';
	import { healthView, instanceView } from '#lib/features/fleet/status.js';
	import { bytes, bytesOf } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
	// A self-hosted server has no plans and no second server to move a database to.
	const shell = useShell();
	const query = createQuery(() => adminDatabaseQuery(params.database));
	const db = $derived(query.data);

	// The server it runs on, for its health and the instance's own state (sleeping included).
	const node = createQuery(() => ({
		...nodeQuery(db?.node_id ?? ''),
		enabled: Boolean(db?.node_id)
	}));
	const instance = $derived(node.data?.instances.find((i) => i.id === db?.instance_id));
	const currentDown = $derived(node.data?.health === 'down');
	const nodes = createQuery(() => ({ ...nodesQuery({}), refetchInterval: false as const }));

	// Says so when a move or tier change finishes while the page is open.
	let lastStatus: string | undefined;
	$effect(() => {
		const status = db?.status;
		if (lastStatus === 'moving' && (status === 'ready' || status === 'sleeping') && db) {
			toast.success(m.admin_db_moved({ ref: db.ref, node: db.node_hostname ?? '–' }));
		}
		lastStatus = status;
	});

	let moveOpen = $state(false);
	let tierOpen = $state(false);
	let tier = $state<DatabaseTier>('free');
	let tierPending = $state(false);
	let tierError = $state<string>();

	function openTier() {
		if (!db) return;
		tier = db.tier === 'free' ? 'paid' : 'free';
		tierError = undefined;
		tierOpen = true;
	}

	async function changeTier(event: SubmitEvent) {
		event.preventDefault();
		if (!db || tierPending) return;
		tierPending = true;
		tierError = undefined;
		try {
			const updated = await adminUpdateDatabase(db.id, { tier });
			queryClient.setQueryData(dbKeys.adminDatabase(db.id), updated);
			void queryClient.invalidateQueries({ queryKey: dbKeys.adminDatabasesAll });
			toast.success(m.admin_db_tier_changed({ ref: db.ref, tier: tierLabel(tier) }));
			tierOpen = false;
		} catch (error) {
			tierError = describeError(error);
		} finally {
			tierPending = false;
		}
	}

	const locked = $derived(db ? isLocked(db.status) : true);
	const message = $derived(db ? statusMessageText(db.status_message) : null);
</script>

{#if query.isPending}
	<div class="mb-5 flex items-center gap-3"><Skeleton class="h-7 w-56" /></div>
	<div class="grid gap-6 md:grid-cols-2">
		<Skeleton class="h-56 rounded-xl" />
		<Skeleton class="h-56 rounded-xl" />
	</div>
{:else if query.isError && !db}
	<PageHeader title={m.nav_databases()} />
	<QueryError error={query.error} retry={() => query.refetch()} />
{:else if db}
	<PageHeader title={db.ref}>
		{#snippet badge()}
			<StatusBadge view={databaseStatusView(db.status)} />
		{/snippet}
		{#snippet actions()}
			{#if shell.cloud}
				<Button variant="outline" disabled={locked} onclick={openTier}>
					{m.admin_db_change_tier()}
				</Button>
				<Button disabled={locked} onclick={() => (moveOpen = true)}>{m.admin_db_move()}</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#if progressText(db.status)}
		<div class="mb-6 grid gap-2" role="status">
			<p class="text-sm">{progressText(db.status)}</p>
			<div class="h-1 overflow-hidden rounded-full bg-gray-4" aria-hidden="true">
				<div
					class="h-full w-1/3 animate-pulse rounded-full bg-accent-text motion-reduce:animate-none"
				></div>
			</div>
		</div>
	{:else if message}
		<p
			class="notice mb-6 {db.status === 'failed' ? 'notice-danger text-danger-text' : ''}"
			role="status"
		>
			{message}
		</p>
	{/if}

	<PlannedMaintenance {db} operator class="mb-6" />

	<div class="grid gap-6 md:grid-cols-2">
		<section aria-labelledby="placement">
			<h2 id="placement" class="mb-3 text-sm font-medium">{m.node_details()}</h2>
			<dl class="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-2 text-sm">
				<dt class="text-gray-11">{m.field_node()}</dt>
				<dd class="flex flex-wrap items-center gap-2">
					{#if db.node_id && db.node_hostname}
						<a href={to.node(db.node_id)} class="font-mono text-[13px] hover:underline">
							{db.node_hostname}
						</a>
						{#if node.data}<StatusBadge view={healthView(node.data.health)} />{/if}
					{:else}
						–
					{/if}
				</dd>
				<dt class="text-gray-11">{m.admin_db_instance()}</dt>
				<dd class="flex flex-wrap items-center gap-2">
					{#if db.instance_id}
						<code class="font-mono text-[12.5px] break-all text-gray-11">{db.instance_id}</code>
						{#if instance}<StatusBadge view={instanceView(instance.state)} />{/if}
					{:else}
						–
					{/if}
				</dd>
				{#if shell.cloud}
					<dt class="text-gray-11">{m.field_tier()}</dt>
					<dd>{tierLabel(db.tier)}</dd>
				{/if}
				<dt class="text-gray-11">{m.servers_col_memory()}</dt>
				<dd class="tabular-nums">{bytes(db.memory_bytes)}</dd>
				<dt class="text-gray-11">{m.admin_db_sleep_after()}</dt>
				<dd>
					{db.sleep_after_s === null
						? m.admin_db_never_sleeps()
						: m.admin_db_idle_minutes({ count: Math.round(db.sleep_after_s / 60) })}
				</dd>
				<dt class="text-gray-11">{m.db_version()}</dt>
				<dd class="tabular-nums">{db.postgres_version}</dd>
				<dt class="text-gray-11">{m.db_window()}</dt>
				<dd>{windowLabel(db.maintenance_window)}</dd>
			</dl>
		</section>

		<section aria-labelledby="usage">
			<h2 id="usage" class="mb-3 text-sm font-medium">{m.field_workspace()}</h2>
			<dl class="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-2 text-sm">
				<dt class="text-gray-11">{m.field_workspace()}</dt>
				<dd class="break-words">{db.workspace_name}</dd>
				{#if db.kind === 'workspace'}
					<dt class="text-gray-11">{m.field_kind()}</dt>
					<dd>{m.wsdb_title()}</dd>
				{:else}
					<dt class="text-gray-11">{m.field_project()}</dt>
					<dd class="break-words">{db.project_name ?? '–'}</dd>
					<dt class="text-gray-11">{m.field_environment()}</dt>
					<dd class="font-mono text-[13px]">{db.environment_name ?? '–'}</dd>
				{/if}
				<dt class="text-gray-11">{m.field_size()}</dt>
				<dd>
					{#if db.size_bytes === null}
						–
					{:else}
						<Meter
							value={db.size_bytes}
							max={db.quota_bytes}
							text={bytesOf(db.size_bytes, db.quota_bytes)}
						/>
					{/if}
				</dd>
				<dt class="text-gray-11">{m.db_connections()}</dt>
				<dd class="tabular-nums">{db.connections === null ? '–' : formatNumber(db.connections)}</dd>
				<dt class="text-gray-11">{m.db_last_active()}</dt>
				<dd>
					{#if db.last_active_at}<RelativeTime iso={db.last_active_at} />{:else}–{/if}
				</dd>
				<dt class="text-gray-11">{m.db_tab_backups()}</dt>
				<dd>
					<span class="mr-2">{backupModeLabel(db.backup.mode)}</span>
					<!-- Off is how the server was set up, not a fault: no word of health for it. -->
					{#if !backupsOff(db.backup)}
						<span class={db.backup.healthy ? '' : 'text-danger-text'}>
							{db.backup.healthy ? m.db_backups_healthy() : m.db_backups_unhealthy()}
						</span>
					{/if}
				</dd>
			</dl>
		</section>
	</div>

	<MoveDialog bind:open={moveOpen} {db} nodes={nodes.data ?? []} {currentDown} />

	<Dialog.Root bind:open={tierOpen}>
		<Dialog.Content class="sm:max-w-md">
			<form class="grid gap-4" onsubmit={changeTier}>
				<Dialog.Header>
					<Dialog.Title>
						{m.admin_db_tier_title({ ref: db.ref, tier: tierLabel(tier) })}
					</Dialog.Title>
					<Dialog.Description>
						{m.admin_db_tier_body({ pool: tier === 'paid' ? 'db-paid' : 'db-free' })}
					</Dialog.Description>
				</Dialog.Header>
				<fieldset class="grid grid-cols-2 gap-2">
					<legend class="sr-only">{m.field_tier()}</legend>
					{#each DATABASE_TIERS as option (option)}
						<label
							class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-gray-2 has-checked:border-foreground"
						>
							<input
								type="radio"
								name="db-tier"
								value={option}
								checked={tier === option}
								onchange={() => (tier = option)}
								disabled={option === db.tier}
								class="accent-foreground"
							/>
							{tierLabel(option)}
						</label>
					{/each}
				</fieldset>
				<FormError message={tierError} />
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button variant="outline" {...props}>{m.action_cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" disabled={tierPending || tier === db.tier}>
						{tierPending ? m.state_working() : m.admin_db_change_tier()}
					</Button>
				</Dialog.Footer>
			</form>
		</Dialog.Content>
	</Dialog.Root>
{/if}
