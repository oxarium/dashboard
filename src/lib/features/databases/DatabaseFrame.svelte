<script lang="ts">
	import type { Database } from '#lib/api/types.js';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { DB_TABS } from '../../../params';
	import { preloadTab } from './DatabaseTab.svelte';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import OctagonXIcon from '@lucide/svelte/icons/octagon-x';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import type { Snippet } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { DatabaseContext, provideDatabase, type DatabaseScope } from './context.svelte';
	import {
		databaseStatusView,
		isTransitional,
		progressText,
		statusMessageText,
		tierLabel
	} from './status';

	/**
	 * Header, state and tabs shared by every database page (environment and Workspace DB).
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
	const context = provideDatabase(
		new DatabaseContext(() => {
			if (db) last = db;
			return { ...scope, db: last!, role: shell.role };
		})
	);

	// The pages are in the shell's second column. Their code loads once the page is idle, so
	// opening one is instant.
	$effect(() => {
		if (!db) return;
		const load = () => DB_TABS.forEach(preloadTab);
		if ('requestIdleCallback' in window) window.requestIdleCallback(load);
		else setTimeout(load, 300);
	});

	// Says so when a restore finishes while the page is open (the banner then disappears).
	let lastStatus: string | undefined;
	$effect(() => {
		const status = db?.status;
		if (lastStatus === 'restoring' && db && (status === 'ready' || status === 'sleeping')) {
			toast.success(m.db_restore_done({ ref: db.ref }));
		}
		lastStatus = status;
	});
	const message = $derived(db ? statusMessageText(db.status_message) : null);
</script>

{#if pending}
	<PageHeader title={m.nav_database()} />
	<div class="grid gap-4" aria-busy="true">
		<Skeleton class="h-9 w-80" />
		<div class="grid gap-3 sm:grid-cols-4">
			{#each [0, 1, 2, 3] as i (i)}<Skeleton class="h-16" />{/each}
		</div>
		<Skeleton class="h-48" />
	</div>
{:else if error}
	<PageHeader title={m.nav_database()} />
	<QueryError {error} {retry} />
{:else if !db}
	<PageHeader title={m.nav_database()} />
	{@render empty()}
{:else}
	<PageHeader title={m.nav_database()}>
		{#snippet badge()}
			<StatusBadge view={databaseStatusView(db.status)} />
		{/snippet}
		{#snippet meta()}
			<code class="font-mono text-[12.5px] text-foreground">{db.ref}</code>
			<span aria-hidden="true">·</span>
			<span class={cn('font-mono text-[12.5px]', context.production && 'text-warning-text')}>
				{scope.label}
			</span>
			<span aria-hidden="true">·</span>
			<span>{tierLabel(db.tier)}</span>
		{/snippet}
	</PageHeader>

	{#if isTransitional(db.status)}
		<div class="mb-4 grid gap-2 card px-4 py-3" role="status" data-testid="db-progress">
			<p class="text-sm">{progressText(db.status)}</p>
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
		<p
			class="mb-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-subtle px-4 py-3 text-sm text-danger-text"
			role="alert"
		>
			<OctagonXIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
			{message ?? m.db_message_unknown()}
		</p>
	{:else if message}
		<p
			class="mb-4 flex items-start gap-2 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-warning-text"
			role="status"
		>
			<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
			{message}
		</p>
	{:else if db.status === 'sleeping'}
		<p class="mb-4 flex items-center gap-2 text-sm text-gray-11" role="status">
			<MoonIcon class="size-4 shrink-0" aria-hidden="true" />
			{m.db_sleeping_note()}
		</p>
	{/if}

	{@render children()}
{/if}
