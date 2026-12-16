<script lang="ts">
	import { dbKeys } from './keys';
	import { queryClient } from '#lib/api/query-client.js';
	import type { DbSession } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Meter from '#lib/features/fleet/Meter.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import LockIcon from '@lucide/svelte/icons/lock';
	import XIcon from '@lucide/svelte/icons/x';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { revokeSession, sessionsQuery } from './api';
	import { useDatabase } from './context.svelte';
	import DatabaseHealth from './DatabaseHealth.svelte';
	import MigrationsSection from './MigrationsSection.svelte';
	import GatedButton from './GatedButton.svelte';
	import LoginDialog from './LoginDialog.svelte';
	import PlannedMaintenance from './PlannedMaintenance.svelte';
	import { isQueryable } from './status';

	const database = useDatabase();
	const db = $derived(database.db);

	const sessions = createQuery(() => ({
		...sessionsQuery(db.id),
		enabled: database.gate('view').allowed
	}));
	const active = $derived(
		(sessions.data ?? []).filter((s) => Date.parse(s.expires_at) > Date.now())
	);

	const users = $derived(Object.entries(db.connection.users));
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

	// The same cells as every page's figures (StatRow): a small label, the figure in the serif.
	const stat = 'grid min-w-0 content-start gap-1 bg-sheet px-5 py-4';
	const term = 'text-[13px] text-gray-11';
	const figure = 'font-display text-[1.75rem] leading-tight tabular-nums sm:text-stat';
</script>

<div class="grid gap-6">
	<PlannedMaintenance {db} />
	<dl
		class="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line shadow-(--elev-sm) lg:grid-cols-4"
	>
		<div class={stat}>
			<dt class={term}>{m.field_size()}</dt>
			<dd class={figure}>{db.size_bytes === null ? '—' : bytes(db.size_bytes)}</dd>
			{#if db.size_bytes !== null}
				<dd class="text-[13px] text-gray-11">
					<Meter
						value={db.size_bytes}
						max={db.quota_bytes}
						text={m.today_sub_of({ quota: bytes(db.quota_bytes) })}
					/>
				</dd>
			{/if}
		</div>
		<div class={stat}>
			<dt class={term}>{m.db_connections()}</dt>
			<dd class={figure}>
				{db.connections === null ? '—' : formatNumber(db.connections)}
			</dd>
		</div>
		<div class={stat}>
			<dt class={term}>{m.db_last_active()}</dt>
			<dd class={figure}>
				{#if db.last_active_at}<RelativeTime iso={db.last_active_at} />{:else}—{/if}
			</dd>
		</div>
		<div class={stat}>
			<dt class={term}>{m.db_version()}</dt>
			<dd class={figure}>{db.postgres_version}</dd>
		</div>
	</dl>

	{#if database.gate('view').allowed}
		<DatabaseHealth {db} />
	{/if}

	<section aria-labelledby="db-connection" class="grid gap-3">
		<h2 id="db-connection" class="text-sm font-medium">{m.db_connection_details()}</h2>
		<dl class="rows text-sm">
			{#each [{ label: m.db_host(), value: db.connection.host }, { label: m.field_port(), value: String(db.connection.port) }, { label: m.db_database_name(), value: db.connection.database }] as row (row.label)}
				<div class="flex items-center gap-3 py-2">
					<dt class="w-28 shrink-0 text-gray-11">{row.label}</dt>
					<!-- The copy button sits inside the value: a list group takes only terms and values. -->
					<dd class="flex min-w-0 flex-1 items-center gap-3">
						<span class="min-w-0 flex-1 truncate font-mono text-[13px]">{row.value}</span>
						<CopyButton
							value={row.value}
							label={m.db_copy_named({ name: row.label })}
							variant="ghost"
							size="icon-sm"
						/>
					</dd>
				</div>
			{/each}
			{#each users as [role, user] (role)}
				<div class="flex items-center gap-3 py-2">
					<dt class="w-28 shrink-0 text-gray-11">
						{m.field_user()} <span class="font-mono text-[12.5px]">{role}</span>
					</dt>
					<dd class="flex min-w-0 flex-1 items-center gap-3">
						<span class="min-w-0 flex-1 truncate font-mono text-[13px]" title={user}>{user}</span>
						<CopyButton
							value={user}
							label={m.db_copy_named({ name: user })}
							variant="ghost"
							size="icon-sm"
						/>
					</dd>
				</div>
			{/each}
		</dl>
	</section>

	{#if db.connection.variables.length > 0}
		<section aria-labelledby="db-variables" class="grid gap-3">
			<div class="flex flex-wrap items-center gap-3">
				<h2 id="db-variables" class="text-sm font-medium">{m.db_managed_variables()}</h2>
				{#if database.variablesHref}
					<a class="ml-auto text-sm text-accent-text hover:underline" href={database.variablesHref}>
						{m.db_open_variables()}
					</a>
				{/if}
			</div>
			<ul class="flex flex-wrap gap-2">
				{#each db.connection.variables as name (name)}
					<li
						class="inline-flex items-center gap-1.5 rounded-lg border bg-surface px-2.5 py-1 font-mono text-[12.5px]"
					>
						<LockIcon class="size-3.5 text-gray-11" aria-hidden="true" />
						{name}
						<span class="sr-only">({m.variables_managed()})</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<section aria-labelledby="db-logins" class="grid gap-3">
		<div class="flex flex-wrap items-center gap-3">
			<h2 id="db-logins" class="text-sm font-medium">{m.db_logins()}</h2>
			<GatedButton
				class="ml-auto"
				gate={loginGate.allowed && !isQueryable(db.status)
					? { allowed: false, reason: m.db_locked_provisioning() }
					: loginGate}
				onclick={() => (loginOpen = true)}
			>
				{m.db_login_create()}
			</GatedButton>
		</div>
		{#if sessions.isPending}
			<RowsSkeleton rows={2} columns={3} />
		{:else if sessions.isError}
			<QueryError error={sessions.error} retry={() => sessions.refetch()} />
		{:else if active.length === 0}
			<p class="text-sm text-gray-11">
				{m.db_logins_empty()}
			</p>
		{:else}
			<ul class="rows" data-testid="db-logins">
				{#each active as session (session.id)}
					<li class="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
						<code class="min-w-0 truncate font-mono text-[13px]">{session.username}</code>
						<span class="rounded bg-gray-3 px-1.5 font-mono text-xs">{session.role}</span>
						<span class="text-gray-11"><ActorLabel actor={session.created_by} /></span>
						<span class="ml-auto text-gray-11">
							{m.field_expires()}
							<RelativeTime iso={session.expires_at} />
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
	</section>

	<!-- A database that is still being made has no migrations to list (the API answers 409). -->
	{#if database.gate('view').allowed && isQueryable(db.status)}
		<MigrationsSection databaseId={db.id} />
	{/if}
</div>

<LoginDialog bind:open={loginOpen} />
<ConfirmDialog
	bind:open={revokeOpen}
	title={m.db_login_revoke_title({ user: revoking?.username ?? '' })}
	description={m.db_login_revoke_body()}
	confirmLabel={m.action_revoke()}
	onConfirm={revoke}
/>
