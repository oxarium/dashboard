<script lang="ts">
	import { page } from '$app/state';
	import type { Database } from '#lib/api/types.js';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import type { Snippet } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { DatabaseContext, provideDatabase, type DatabaseScope } from './context.svelte';
	import {
		backupsOff,
		databaseStatusView,
		isTransitional,
		progressText,
		statusMessageText
	} from './status';

	/**
	 * The bar and the state shared by every database page (environment and Workspace DB).
	 * Children render only once the database is known, and read it through `useDatabase()`.
	 */
	let {
		db,
		pending,
		error,
		retry,
		scope,
		empty,
		children
	}: {
		db: Database | null | undefined;
		pending: boolean;
		error: unknown;
		retry: () => void;
		scope: Omit<DatabaseScope, 'db' | 'role'>;
		empty: Snippet;
		children: Snippet;
	} = $props();

	const shell = useShell();

	// Keeps the last known database while the page leaves (deleted, navigating away).
	let last: Database | undefined;
	provideDatabase(
		new DatabaseContext(() => {
			if (db) last = db;
			return { ...scope, db: last!, role: shell.role };
		})
	);

	// Says so when a restore finishes while the page is open (the banner then disappears).
	let lastStatus: string | undefined;
	$effect(() => {
		const status = db?.status;
		if (lastStatus === 'restoring' && db && (status === 'ready' || status === 'sleeping')) {
			toast.success(m.db_restore_done({ ref: db.ref }));
		}
		lastStatus = status;
	});
	// Without storage there is no archive that could be failing: off is not a fault.
	const message = $derived(
		db && !(backupsOff(db.backup) && db.status_message === 'archive_failing')
			? statusMessageText(db.status_message, shell.cloud)
			: null
	);

	const TITLE: Record<string, () => string> = {
		tables: m.db_tab_tables,
		sql: m.db_tab_sql,
		backups: m.db_tab_backups,
		settings: m.nav_settings
	};
	const title = $derived((TITLE[page.params.tab ?? ''] ?? m.nav_database)());
	// Tables and SQL take the whole screen; what the database has to say sits in a strip above.
	const fill = $derived(page.params.tab === 'tables' || page.params.tab === 'sql');
	// Above a page of cards, a calm line (progress, asleep) sits on a sheet of its own, not the paper.
	const SHEET = 'rounded-lg border border-line bg-sheet px-5 py-3 shadow-(--elev-sm)';
</script>

{#if pending}
	<PageHeader {title} />
	<div class="grid gap-4" aria-busy="true">
		<Skeleton class="h-9 w-80" />
		<div class="grid gap-3 sm:grid-cols-4">
			{#each [0, 1, 2, 3] as i (i)}<Skeleton class="h-16" />{/each}
		</div>
		<Skeleton class="h-48" />
	</div>
{:else if error}
	<PageHeader {title} />
	<QueryError {error} {retry} />
{:else if !db}
	<PageHeader {title} />
	{@render empty()}
{:else}
	<PageHeader {title}>
		{#snippet badge()}
			<!-- State always with a word, the calm one too. -->
			<StatusBadge view={databaseStatusView(db.status)} />
		{/snippet}
	</PageHeader>

	{#if isTransitional(db.status) || db.status === 'failed' || message || db.status === 'sleeping'}
		<div class={fill ? 'border-b px-(--edge) py-3' : 'mb-4'}>
			{#if isTransitional(db.status)}
				<div class={['grid gap-2', !fill && SHEET]} role="status" data-testid="db-progress">
					<p class="text-sm">{progressText(db.status, shell.cloud)}</p>
					<div
						class="h-1 overflow-hidden rounded-full bg-gray-4"
						role="progressbar"
						aria-label={m.db_progress_label()}
					>
						<div
							class="h-full w-1/3 animate-pulse rounded-full bg-accent-9 motion-reduce:animate-none"
						></div>
					</div>
				</div>
			{:else if db.status === 'failed'}
				<p class="notice notice-danger text-danger-text" role="alert">
					{message ?? m.db_message_unknown()}
				</p>
			{:else if message}
				<p class="notice" role="status">
					{message}
				</p>
			{:else if db.status === 'sleeping'}
				<p class={['flex items-center gap-2 text-sm text-gray-11', !fill && SHEET]} role="status">
					<MoonIcon class="size-4 shrink-0" aria-hidden="true" />
					{m.db_sleeping_note()}
				</p>
			{/if}
		</div>
	{/if}

	{@render children()}
{/if}
