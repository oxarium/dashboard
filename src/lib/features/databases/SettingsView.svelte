<script lang="ts">
	import { goto } from '$app/navigation';
	import { describeError, hasCode } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { dbKeys } from './keys';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Extension, ExtensionName, MaintenanceWindow, Weekday } from '#lib/api/types.js';
	import { EXTENSIONS } from './constants';
	import Card from '#lib/components/common/Card.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { documentVisible } from '#lib/features/fleet/live.js';
	import { backupsOff, isArchived, tierLabel } from './status';
	import { Button } from '#lib/components/ui/button/index.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		applyDatabase,
		archiveDatabase,
		deleteDatabase,
		dropExtension,
		extensionsQuery,
		installExtension,
		refreshDatabase,
		rotateCredentials,
		rotatePreviewLogin,
		setMaintenanceWindow,
		unarchiveDatabase,
		updateDatabase
	} from './api';
	import AdviceCard from '#lib/features/data-api/AdviceCard.svelte';
	import DataApiCard from '#lib/features/data-api/DataApiCard.svelte';
	import NumbersCard from '#lib/features/data-api/NumbersCard.svelte';
	import { dataApiQuery, hasLimits } from '#lib/features/data-api/api.js';
	import { useDatabase } from './context.svelte';
	import GatedButton from './GatedButton.svelte';
	import MemoryCard from './MemoryCard.svelte';
	import { localDay, localHours, utcDay, weekdayName, WEEKDAYS } from './maintenance';
	import PlannedMaintenance from './PlannedMaintenance.svelte';
	import RotateDialog from './RotateDialog.svelte';
	import { dayTime } from '#lib/i18n/format.js';

	const database = useDatabase();
	const db = $derived(database.db);
	// The Data API card's own query: while it is on, its advice stands beside it.
	const dataApi = createQuery(() => ({
		...dataApiQuery(db.project_id ?? ''),
		enabled: db.kind === 'project' && Boolean(db.project_id)
	}));

	// ------------------------------------------------------------------ statement timeout
	const settingsGate = $derived(database.gate('settings'));
	let seconds = $state(String(Math.round(database.db.statement_timeout_ms / 1000)));
	let timeoutError = $state<string>();
	let saving = $state(false);

	async function saveTimeout(event: SubmitEvent) {
		event.preventDefault();
		if (!settingsGate.allowed || saving) return;
		const value = Number(seconds);
		if (!Number.isInteger(value) || value < 1 || value > 600) {
			timeoutError = m.db_timeout_range();
			return;
		}
		timeoutError = undefined;
		saving = true;
		try {
			applyDatabase(await updateDatabase(db.id, value * 1000));
			toast.success(m.settings_saved());
		} catch (error) {
			timeoutError = describeError(error);
		} finally {
			saving = false;
		}
	}

	// ---------------------------------------------------------------- maintenance window
	// Chosen in the viewer's own zone and kept in UTC: `day` is the viewer's day, `hour` the UTC
	// hour (a zone with half hours starts its windows at :30), each hour labelled by its local time.
	type DayChoice = 'none' | 'daily' | Weekday;
	const initialWindow = database.db.maintenance_window ?? null;
	let day = $state<DayChoice>(initialWindow ? (localDay(initialWindow) ?? 'daily') : 'none');
	let hour = $state(initialWindow?.hour ?? 2);
	const DAY_CHOICES: readonly DayChoice[] = ['none', 'daily', ...WEEKDAYS];
	const HOURS = localHours();
	const dayLabel = (choice: DayChoice) =>
		choice === 'none'
			? m.db_window_none()
			: choice === 'daily'
				? m.db_window_every_day()
				: weekdayName(choice);
	const hourLabel = (h: number) => HOURS.find((option) => option.hour === h)?.label ?? '';
	let windowError = $state<string>();
	let savingWindow = $state(false);
	const chosenWindow = $derived<MaintenanceWindow | null>(
		day === 'none' ? null : { weekday: day === 'daily' ? null : utcDay(day, hour), hour }
	);
	const windowHint = $derived(chosenWindow ? undefined : m.db_window_none_hint());

	async function saveWindow(event: SubmitEvent) {
		event.preventDefault();
		if (!settingsGate.allowed || savingWindow) return;
		windowError = undefined;
		savingWindow = true;
		try {
			applyDatabase(await setMaintenanceWindow(db.id, chosenWindow));
			toast.success(m.settings_saved());
		} catch (error) {
			windowError = describeError(error);
		} finally {
			savingWindow = false;
		}
	}

	// ------------------------------------------------------------------------ extensions
	type ExtensionState = 'on' | 'off' | 'installing' | 'dropping';
	const extensionGate = $derived(database.gate('extension'));
	const extensions = createQuery(() => ({
		...extensionsQuery(db.id),
		refetchInterval: (query: { state: { data?: Extension[] } }) =>
			documentVisible() && pendingIn(query.state.data) ? 3000 : false,
		refetchIntervalInBackground: false
	}));

	function stateOf(name: ExtensionName, list: Extension[] | undefined): ExtensionState {
		const wanted = db.extensions.includes(name);
		const installed = list?.find((e) => e.name === name)?.installed ?? false;
		if (wanted) return installed ? 'on' : 'installing';
		return installed ? 'dropping' : 'off';
	}
	function pendingIn(list: Extension[] | undefined): boolean {
		return EXTENSIONS.some((name) => {
			const state = stateOf(name, list);
			return state === 'installing' || state === 'dropping';
		});
	}

	let busy = $state<ExtensionName | null>(null);
	let extensionErrors = $state<Partial<Record<ExtensionName, string>>>({});

	async function toggle(name: ExtensionName, on: boolean) {
		if (!extensionGate.allowed || busy) return;
		busy = name;
		extensionErrors = { ...extensionErrors, [name]: undefined };
		try {
			const result = on ? await installExtension(db.id, name) : await dropExtension(db.id, name);
			if (result.kind === 'pending') toast.info(m.db_change_pending());
			await Promise.all([
				refreshDatabase(db),
				queryClient.invalidateQueries({ queryKey: dbKeys.extensions(db.id) })
			]);
		} catch (error) {
			const inUse = !on && hasCode(error, 'extension_in_use');
			extensionErrors = {
				...extensionErrors,
				[name]: inUse ? m.db_extension_in_use({ name }) : describeError(error)
			};
		} finally {
			busy = null;
		}
	}

	const DESCRIPTION: Record<ExtensionName, () => string> = {
		vector: m.db_ext_vector,
		pg_stat_statements: m.db_ext_pg_stat_statements,
		pgcrypto: m.db_ext_pgcrypto,
		citext: m.db_ext_citext,
		pg_trgm: m.db_ext_pg_trgm
	};

	// ------------------------------------------------------------------------- passwords
	const rotateGate = $derived(database.gate('rotate'));
	/** The login being given a new password: one of the database's, or a project's previews'. */
	type Rotating =
		| { kind: 'role'; role: 'app' | 'migration' }
		| { kind: 'previews'; projectId: string; project: string };
	let rotating = $state<Rotating | null>(null);
	let rotateOpen = $state(false);
	const ROTATABLE = ['app', 'migration'] as const;
	const VARIABLE = { app: 'DATABASE_URL', migration: 'DATABASE_MIGRATION_URL' } as const;
	// Logins whose old password still works after a rotation, until when (a newer field: older
	// servers leave it out).
	const previousUntil = $derived(
		(db.connection as { previous_until?: Record<string, string> }).previous_until ?? {}
	);
	// The Workspace DB: each project's previews have a login of their own.
	const previewLogins = $derived(
		db.kind === 'workspace'
			? Object.values(db.connection.user_projects ?? {}).sort((a, b) =>
					a.project_name.localeCompare(b.project_name)
				)
			: []
	);
	const rotateTitle = $derived(
		rotating?.kind === 'previews'
			? m.db_rotate_previews_title({ project: rotating.project })
			: m.db_rotate_title({ role: rotating?.kind === 'role' ? rotating.role : '' })
	);

	async function rotate(immediately: boolean) {
		const target = rotating;
		if (!target) return;
		if (target.kind === 'previews') {
			await rotatePreviewLogin(target.projectId, immediately);
			toast.success(m.db_rotated_previews({ project: target.project }));
		} else {
			const result = await rotateCredentials(db.id, target.role, immediately);
			toast.success(
				result.kind === 'pending' ? m.db_change_pending() : m.db_rotated({ role: target.role })
			);
		}
		void refreshDatabase(db);
	}

	// ----------------------------------------------------------------------------- pause
	// A project database can be paused and resumed (developers; the workspace's own cannot).
	const shell = useShell();
	const archived = $derived(isArchived(db));
	// A pause keeps the data as a backup: a server without storage has none to keep it in (501).
	const mayPause = $derived(
		shell.can('developer') &&
			db.kind === 'project' &&
			(archived || (!backupsOff(db.backup) && (db.status === 'ready' || db.status === 'sleeping')))
	);
	let pauseOpen = $state(false);
	let resuming = $state(false);

	async function pause() {
		await archiveDatabase(db.id);
		toast.success(m.db_paused({ ref: db.ref }));
		void refreshDatabase(db);
	}

	async function resume() {
		resuming = true;
		try {
			await unarchiveDatabase(db.id);
			toast.success(m.db_resumed({ ref: db.ref }));
			void refreshDatabase(db);
		} catch (error) {
			// On Free, a third running project is refused: the sentence says to pause one first.
			toastFailure(error);
		} finally {
			resuming = false;
		}
	}

	// ---------------------------------------------------------------------------- delete
	const deleteGate = $derived(database.gate('delete'));
	let deleteOpen = $state(false);

	async function remove(typed: string) {
		await deleteDatabase(db.id, typed);
		toast.success(m.db_deleted({ ref: db.ref }));
		applyDatabase({ ...db, status: 'deleting' });
		void refreshDatabase(db);
		if (db.environment_id) {
			void queryClient.invalidateQueries({ queryKey: keys.variables(db.environment_id) });
		}
		if (db.project_id) {
			void queryClient.invalidateQueries({ queryKey: keys.environments(db.project_id) });
		}
		void goto(database.base);
	}
</script>

<!-- Wide: the project's Data API across the top (a project database only), then what configures
     the database on the left, its schedule and extensions on the right, the destructive group
     across the bottom. Narrow: one column in the same order. -->
<div class="@container">
	<div class="grid gap-4">
		{#if db.kind === 'project' && db.project_id}
			<div
				class={cn('grid items-start gap-4', dataApi.data?.enabled && '@4xl:grid-cols-2')}
				data-testid="db-settings-data-api"
			>
				<DataApiCard projectId={db.project_id} admin={shell.can('admin')} />
				{#if db.environment_id && dataApi.data?.enabled}
					<AdviceCard
						projectId={db.project_id}
						environmentId={db.environment_id}
						databaseId={db.id}
						gate={database.gate('query_write')}
						serverBypassesRls={dataApi.data?.server_bypasses_rls ?? null}
					/>
					{#if hasLimits(dataApi.data)}
						<div class="@4xl:col-span-2">
							<NumbersCard projectId={db.project_id} environmentId={db.environment_id} />
						</div>
					{/if}
				{/if}
			</div>
		{/if}
		<div class="grid items-start gap-4 @4xl:grid-cols-2">
			<div class="grid gap-4" data-testid="db-settings-config">
				<Card title={m.db_identity()}>
					<div class="grid gap-3">
						<dl class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2 text-sm">
							<dt class="text-[13px] text-gray-11">{m.db_identity_ref()}</dt>
							<dd class="flex min-w-0 items-center gap-1">
								<code class="truncate font-mono text-[13px]">{db.ref}</code>
								<CopyButton value={db.ref} variant="ghost" size="icon-sm" />
							</dd>
							<!-- A self-hosted server has no plans: its tier only says how backups run. -->
							{#if shell.cloud}
								<dt class="text-[13px] text-gray-11">{m.db_identity_plan()}</dt>
								<dd>{tierLabel(db.tier)}</dd>
							{/if}
						</dl>
					</div>
				</Card>
				{#if !shell.cloud}
					<MemoryCard />
				{/if}
				<Card title={m.db_statement_timeout()}>
					<div class="grid gap-3">
						<form class="flex flex-wrap items-end gap-3" onsubmit={saveTimeout} novalidate>
							<Field
								id="db-timeout-seconds"
								label={m.db_memory_limit()}
								error={timeoutError}
								class="w-40"
							>
								{#snippet children(props)}
									<div class="relative">
										<Input
											{...props}
											aria-describedby={[props['aria-describedby'], 'db-timeout-unit']
												.filter(Boolean)
												.join(' ')}
											type="number"
											inputmode="numeric"
											min="1"
											max="600"
											step="1"
											bind:value={seconds}
											readonly={!settingsGate.allowed}
											class="pr-14 tabular-nums"
										/>
										<span
											id="db-timeout-unit"
											class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-gray-11"
										>
											{m.db_seconds_unit()}
										</span>
									</div>
								{/snippet}
							</Field>
							<div class={timeoutError ? 'mb-6' : ''}>
								<GatedButton gate={settingsGate} type="submit" disabled={saving}>
									{saving ? m.state_saving() : m.action_save()}
								</GatedButton>
							</div>
						</form>
					</div>
				</Card>
				<Card title={m.db_credentials()}>
					<div class="grid gap-3">
						<ul class="-my-2.5 divide-y divide-line">
							{#each ROTATABLE as role (role)}
								<li class="flex flex-wrap items-center gap-3 py-2.5" data-testid="db-login-{role}">
									<div class="grid min-w-0 gap-0.5">
										<div class="flex flex-wrap items-baseline gap-3">
											<span class="font-mono text-[13px]">{role}</span>
											{#if db.connection.variables.includes(VARIABLE[role])}
												<span class="font-mono text-xs text-gray-11">{VARIABLE[role]}</span>
											{/if}
										</div>
										{#if previousUntil[role]}
											<span class="text-[13px] text-gray-11">
												{m.db_previous_until({ time: dayTime(previousUntil[role]) })}
											</span>
										{/if}
									</div>
									<GatedButton
										class="ml-auto"
										gate={rotateGate}
										label={m.db_rotate_named({ role })}
										onclick={() => {
											rotating = { kind: 'role', role };
											rotateOpen = true;
										}}
									>
										{m.db_rotate()}
									</GatedButton>
								</li>
							{/each}
							{#each previewLogins as login (login.project_id)}
								<li
									class="flex flex-wrap items-center gap-3 py-2.5"
									data-testid="db-login-previews"
								>
									<span class="text-[13px]">
										{m.db_previews_login({ project: login.project_name })}
									</span>
									<GatedButton
										class="ml-auto"
										gate={rotateGate}
										label={m.db_rotate_previews_named({ project: login.project_name })}
										onclick={() => {
											rotating = {
												kind: 'previews',
												projectId: login.project_id,
												project: login.project_name
											};
											rotateOpen = true;
										}}
									>
										{m.db_rotate()}
									</GatedButton>
								</li>
							{/each}
						</ul>
					</div>
				</Card>
			</div>
			<div class="grid gap-4" data-testid="db-settings-schedule">
				<Card title={m.db_window()}>
					<div class="grid gap-3">
						<PlannedMaintenance {db} />
						<form class="grid gap-3" onsubmit={saveWindow} novalidate>
							<p class="text-sm text-gray-11">{m.db_window_body()}</p>
							<div class="flex flex-wrap items-end gap-3">
								<div class="grid gap-1.5">
									<Label for="db-window-day">{m.db_window_day()}</Label>
									<Select.Root
										type="single"
										value={day}
										onValueChange={(next) => (day = next as DayChoice)}
										disabled={!settingsGate.allowed}
									>
										<Select.Trigger id="db-window-day" class="w-40">
											{dayLabel(day)}
										</Select.Trigger>
										<Select.Content>
											{#each DAY_CHOICES as choice (choice)}
												<Select.Item value={choice} label={dayLabel(choice)}>
													{dayLabel(choice)}
												</Select.Item>
											{/each}
										</Select.Content>
									</Select.Root>
								</div>
								<div class="grid gap-1.5">
									<Label for="db-window-hour">{m.db_window_hour()}</Label>
									<Select.Root
										type="single"
										value={String(hour)}
										onValueChange={(next) => (hour = Number(next))}
										disabled={!settingsGate.allowed || day === 'none'}
									>
										<Select.Trigger id="db-window-hour" class="w-36 tabular-nums">
											{hourLabel(hour)}
										</Select.Trigger>
										<Select.Content>
											{#each HOURS as option (option.hour)}
												<Select.Item
													value={String(option.hour)}
													label={option.label}
													class="tabular-nums"
												>
													{option.label}
												</Select.Item>
											{/each}
										</Select.Content>
									</Select.Root>
								</div>
								<GatedButton gate={settingsGate} type="submit" disabled={savingWindow}>
									{savingWindow ? m.state_saving() : m.action_save()}
								</GatedButton>
							</div>
							{#if windowHint}
								<p class="text-xs text-gray-11" aria-live="polite">{windowHint}</p>
							{/if}
							{#if windowError}
								<p class="text-sm text-danger-text" role="alert">{windowError}</p>
							{/if}
						</form>
					</div>
				</Card>
				<Card title={m.db_extensions()}>
					<div class="grid gap-3">
						{#if extensions.isPending}
							<RowsSkeleton rows={5} columns={2} />
						{:else if extensions.isError}
							<QueryError error={extensions.error} retry={() => extensions.refetch()} />
						{:else}
							<ul class="-my-2.5 divide-y divide-line" data-testid="db-extensions">
								{#each EXTENSIONS as name (name)}
									{@const state = stateOf(name, extensions.data)}
									{@const on = state === 'on' || state === 'installing'}
									{@const error = extensionErrors[name]}
									<li class="grid gap-1 py-2.5">
										<div class="flex items-center gap-3">
											<div class="grid min-w-0 flex-1 gap-0.5">
												<span class="font-mono text-[13px]">{name}</span>
												<span class="text-xs text-gray-11">{DESCRIPTION[name]()}</span>
											</div>
											{#if state === 'installing' || state === 'dropping'}
												<span class="text-xs text-accent-text" role="status">
													{state === 'installing'
														? m.db_extension_installing()
														: m.db_extension_dropping()}
												</span>
											{/if}
											<Switch
												checked={on}
												label={m.db_extension_toggle({ name })}
												disabled={!extensionGate.allowed ||
													busy !== null ||
													state === 'dropping' ||
													state === 'installing'}
												reason={extensionGate.reason ??
													(state === 'installing'
														? m.db_extension_installing()
														: state === 'dropping'
															? m.db_extension_dropping()
															: m.state_working())}
												onchange={(next) => void toggle(name, next)}
											/>
										</div>
										{#if error}
											<p class="text-sm text-danger-text" role="alert">{error}</p>
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				</Card>
			</div>
		</div>
		<div class="grid items-start gap-4 @4xl:has-[>:nth-child(2)]:grid-cols-2">
			{#if mayPause}
				<Card title={m.db_pause_title()}>
					<div class="grid gap-3">
						<div class="flex flex-wrap items-center gap-3">
							<p class="min-w-0 flex-1 text-sm text-gray-11">
								{archived ? m.db_resume_body() : m.db_pause_body()}
							</p>
							{#if archived}
								<Button variant="outline" disabled={resuming} onclick={resume}>
									{m.db_resume()}
								</Button>
							{:else}
								<Button variant="outline" onclick={() => (pauseOpen = true)}>{m.db_pause()}</Button>
							{/if}
						</div>
					</div>
				</Card>
			{/if}
			<Card title={m.db_delete()} danger>
				<div class="grid gap-3">
					<div class="flex flex-wrap items-center gap-3">
						<p class="min-w-0 flex-1 text-sm text-gray-11">
							{backupsOff(db.backup)
								? m.db_delete_body_no_backups()
								: m.db_delete_body({ days: db.backup.retention_days })}
						</p>
						<GatedButton
							gate={deleteGate}
							variant="destructive"
							onclick={() => (deleteOpen = true)}
						>
							{m.db_delete()}
						</GatedButton>
					</div>
				</div>
			</Card>
		</div>
	</div>
</div>

<ConfirmDialog
	bind:open={pauseOpen}
	title={m.db_pause_confirm_title({ ref: db.ref })}
	description={m.db_pause_body()}
	confirmLabel={m.db_pause()}
	tone="default"
	onConfirm={pause}
/>
<RotateDialog bind:open={rotateOpen} title={rotateTitle} onrotate={rotate} />
<TypeToConfirm
	bind:open={deleteOpen}
	title={m.db_delete_title({ ref: db.ref })}
	description={m.db_delete_body({ days: db.backup.retention_days })}
	name={db.ref}
	confirmLabel={m.db_delete()}
	onConfirm={remove}
/>
