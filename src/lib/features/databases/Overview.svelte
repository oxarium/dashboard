<script lang="ts">
	import { dbKeys } from './keys';
	import { queryClient } from '#lib/api/query-client.js';
	import type { DbSession } from '#lib/api/types.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Card from '#lib/components/common/Card.svelte';
	import UsageMeter from '#lib/components/data/Meter.svelte';
	import NumbersCard from '#lib/features/data-api/NumbersCard.svelte';
	import { dataApiQuery, hasLimits } from '#lib/features/data-api/api.js';
	import { bytes, percent } from '#lib/features/fleet/units.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import LockIcon from '@lucide/svelte/icons/lock';
	import XIcon from '@lucide/svelte/icons/x';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { revokeSession, sessionsQuery } from './api';
	import ConnectionUser from './ConnectionUser.svelte';
	import { useDatabase } from './context.svelte';
	import DatabaseHealth from './DatabaseHealth.svelte';
	import MigrationsSection from './MigrationsSection.svelte';
	import GatedButton from './GatedButton.svelte';
	import LoginDialog from './LoginDialog.svelte';
	import PlannedMaintenance from './PlannedMaintenance.svelte';
	import { backupsOff, isQueryable } from './status';

	const database = useDatabase();
	const db = $derived(database.db);

	const sessions = createQuery(() => ({
		...sessionsQuery(db.id),
		enabled: database.gate('view').allowed
	}));
	// Its traffic stands here while it is on.
	const dataApi = createQuery(() => ({
		...dataApiQuery(db.project_id ?? ''),
		enabled: db.kind === 'project' && Boolean(db.project_id) && database.gate('view').allowed
	}));
	const active = $derived(
		(sessions.data ?? []).filter((s) => Date.parse(s.expires_at) > Date.now())
	);

	// "User · <project>" on the Workspace DB, "User · app" on a project's own database.
	const users = $derived(
		Object.entries(db.connection.users).map(([role, user]) => {
			const project = db.connection.user_projects?.[role];
			return {
				role,
				user,
				projectId: project?.project_id ?? null,
				label: m.db_user_named({ name: project?.project_name ?? role })
			};
		})
	);
	const revealGate = $derived(database.gate('reveal'));
	// The weakest login this person may create decides whether the button works at all.
	const loginGate = $derived(database.gate('session_readonly'));

	let loginOpen = $state(false);
	let revoking = $state<DbSession | null>(null);
	let revokeOpen = $state(false);

	async function revoke() {
		const session = revoking;
		if (!session) return;
		await revokeSession(db.id, session.id);
		queryClient.setQueryData<DbSession[]>(dbKeys.sessions(db.id), (list) =>
			list?.filter((s) => s.id !== session.id)
		);
		toast.success(m.db_login_revoked());
	}

	const term = 'text-gray-11';
</script>

<!-- How it is doing over time leads; what it holds, how to reach it and who is let in stand in
     the rail, each a short card. -->
<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
	<div class="grid min-w-0 gap-6">
		<PlannedMaintenance {db} />
		{#if database.gate('view').allowed}
			<DatabaseHealth {db} sizeHref="{database.tab('settings')}#db-memory" />
		{/if}
		{#if db.project_id && db.environment_id && dataApi.data?.enabled && hasLimits(dataApi.data)}
			<NumbersCard projectId={db.project_id} environmentId={db.environment_id} />
		{/if}
		<!-- A database that is still being made has no migrations to list (the API answers 409). -->
		{#if database.gate('view').allowed && isQueryable(db.status)}
			<MigrationsSection databaseId={db.id} />
		{/if}
	</div>

	<div class="grid min-w-0 gap-6 max-lg:order-first">
		<Card title={m.db_usage()}>
			<div class="grid gap-4" data-testid="db-usage">
				{#if db.size_bytes !== null}
					<UsageMeter
						label={m.field_size()}
						used={bytes(db.size_bytes)}
						limit={bytes(db.quota_bytes)}
						share={percent(db.size_bytes, db.quota_bytes)}
						over={db.size_bytes > db.quota_bytes}
					/>
				{/if}
				<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
					<dt class={term}>{m.db_connections()}</dt>
					<dd class="text-right tabular-nums">
						{db.connections === null ? '—' : formatNumber(db.connections)}
					</dd>
					<dt class={term}>{m.db_last_active()}</dt>
					<dd class="text-right">
						{#if db.last_active_at}<RelativeTime iso={db.last_active_at} />{:else}—{/if}
					</dd>
					<dt class={term}>{m.db_last_backup()}</dt>
					<dd class="text-right">
						{#if backupsOff(db.backup)}<span class="text-gray-11">
								{m.db_backup_mode_off()}
							</span>{:else if db.backup.last_backup_at}<RelativeTime
								iso={db.backup.last_backup_at}
							/>{:else}{m.db_backups_empty()}{/if}
					</dd>
					<dt class={term}>{m.db_version()}</dt>
					<dd class="text-right tabular-nums">{db.postgres_version}</dd>
				</dl>
			</div>
		</Card>

		<Card title={m.db_connection_details()} flush>
			<dl class="rows text-[13px]">
				{#each [{ label: m.db_host(), value: db.connection.host }, { label: m.field_port(), value: String(db.connection.port) }, { label: m.db_database_name(), value: db.connection.database }] as row (row.label)}
					<div class="row min-h-10 gap-3">
						<dt class="w-28 shrink-0 text-gray-11">{row.label}</dt>
						<!-- The copy button sits inside the value: a list group takes only terms and values. -->
						<dd class="flex min-w-0 flex-1 items-center gap-1">
							<span class="min-w-0 truncate font-mono">{row.value}</span>
							<CopyButton
								value={row.value}
								label={m.db_copy_named({ name: row.label })}
								variant="ghost"
								size="icon-sm"
							/>
						</dd>
					</div>
				{/each}
				{#each users as row (row.role)}
					<ConnectionUser databaseId={db.id} {...row} gate={revealGate} />
				{/each}
			</dl>
			{#if db.connection.variables.length > 0}
				<div class="grid gap-2 border-t border-line px-5 py-3">
					<div class="flex items-center gap-3 text-[13px]">
						<span class="text-gray-11">{m.db_managed_variables()}</span>
						{#if database.variablesHref}
							<a class="ml-auto text-accent-text hover:underline" href={database.variablesHref}>
								{m.db_open_variables()}
							</a>
						{/if}
					</div>
					<ul class="flex flex-wrap gap-1.5">
						{#each db.connection.variables as name (name)}
							<li
								class="inline-flex items-center gap-1 rounded-md border bg-surface px-2 py-0.5 font-mono text-xs"
							>
								<LockIcon class="size-3 text-gray-11" aria-hidden="true" />
								{name}
								<span class="sr-only">({m.variables_managed()})</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
		</Card>

		<Card
			title={m.db_logins()}
			count={active.length > 0 ? formatNumber(active.length) : undefined}
			flush
		>
			{#snippet actions()}
				<GatedButton
					size="sm"
					variant="outline"
					gate={loginGate.allowed && !isQueryable(db.status)
						? { allowed: false, reason: m.db_locked_provisioning() }
						: loginGate}
					onclick={() => (loginOpen = true)}
				>
					{m.db_login_create()}
				</GatedButton>
			{/snippet}
			{#if sessions.isPending}
				<div class="px-5"><RowsSkeleton rows={1} columns={2} /></div>
			{:else if sessions.isError}
				<div class="p-5">
					<QueryError error={sessions.error} retry={() => sessions.refetch()} />
				</div>
			{:else if active.length === 0}
				<p class="flex min-h-11 items-center px-5 text-[13px] text-gray-11">
					{m.db_logins_empty()}
				</p>
			{:else}
				<ul class="rows" data-testid="db-logins">
					{#each active as session (session.id)}
						<li class="row min-h-11 gap-2 py-2 text-[13px]">
							<span class="min-w-0 flex-1">
								<code class="block truncate font-mono">{session.username}</code>
								<span class="block truncate text-gray-11">
									<span class="font-mono text-xs">{session.role}</span> ·
									{m.field_expires()}
									<RelativeTime iso={session.expires_at} />
								</span>
							</span>
							{#if database.gate(session.role === 'readonly' ? 'session_readonly' : 'session_write').allowed}
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={m.db_login_revoke_named({ user: session.username })}
									onclick={() => {
										revoking = session;
										revokeOpen = true;
									}}
								>
									<XIcon aria-hidden="true" />
								</Button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</Card>
	</div>
</div>

<LoginDialog bind:open={loginOpen} />
<ConfirmDialog
	bind:open={revokeOpen}
	title={m.db_login_revoke_title({ user: revoking?.username ?? '' })}
	description={m.db_login_revoke_body()}
	confirmLabel={m.action_revoke()}
	onConfirm={revoke}
/>
