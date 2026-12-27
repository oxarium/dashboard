<script lang="ts">
	import { hasCode, notOnServer } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import WaitingForBackend from '#lib/components/common/WaitingForBackend.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import LoaderIcon from '@lucide/svelte/icons/loader';
	import { toast } from 'svelte-sonner';
	import { cancelImport, importKeys, importQuery, type Import } from './api';
	import CutoverPanel from './CutoverPanel.svelte';
	import DatabaseReport from './DatabaseReport.svelte';
	import ImportSteps from './ImportSteps.svelte';
	import SourceCard from './SourceCard.svelte';
	import UsersReport from './UsersReport.svelte';
	import VercelReport from './VercelReport.svelte';
	import VerificationCard from './VerificationCard.svelte';
	import { canCancel, errorText, stateView } from './status';

	/** One import: where it is, what to do next, and its report. */
	let { importId }: { importId: string } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const back = $derived(to.projectImports(ws.slug, project.id));
	const query = createQuery(() => importQuery(importId));
	const item = $derived(query.data);

	const preview = $derived(
		item?.preview_environment_id
			? shell.environments.find((e) => e.id === item.preview_environment_id)
			: undefined
	);
	const previewHref = $derived(
		preview && item
			? item.sources.includes('supabase')
				? to.database(ws.slug, project.id, preview.name)
				: to.variables(ws.slug, project.id, preview.name)
			: undefined
	);
	const production = $derived(
		shell.environments.find((e) => e.kind === 'production')?.name ?? 'production'
	);
	const running = $derived(
		item?.state === 'queued' || item?.state === 'importing' || item?.state === 'verifying'
	);
	const ended = $derived(
		item?.state === 'failed' || item?.state === 'canceled' || item?.state === 'expired'
	);
	const title = $derived(
		!item
			? m.import_title()
			: item.sources.length === 2
				? m.import_title_both()
				: item.sources[0] === 'vercel'
					? m.import_title_vercel()
					: m.import_title_supabase()
	);

	let cancelOpen = $state(false);
	async function cancel() {
		const canceled = await cancelImport(importId);
		queryClient.setQueryData<Import>(importKeys.detail(importId), canceled);
		void queryClient.invalidateQueries({ queryKey: importKeys.list(project.id) });
		void queryClient.invalidateQueries({ queryKey: keys.approvalsAll(ws.id) });
		void queryClient.invalidateQueries({ queryKey: keys.summary(ws.id) });
		toast.success(m.import_canceled_toast());
	}
</script>

<a
	href={back}
	class="mb-4 inline-flex items-center gap-1 rounded text-sm text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
>
	<ChevronLeftIcon class="size-4" aria-hidden="true" />
	{m.import_back()}
</a>

{#if query.isPending}
	<div class="grid gap-4" aria-busy="true">
		<Skeleton class="h-8 w-72" />
		<Skeleton class="h-4 w-96" />
		<Skeleton class="h-40 rounded-xl" />
	</div>
{:else if query.isError && hasCode(query.error, 'not_found')}
	<EmptyState title={m.import_missing()}>
		{#snippet action()}
			<Button href={back} variant="outline">{m.import_back()}</Button>
		{/snippet}
	</EmptyState>
{:else if query.isError}
	{#if notOnServer(query.error)}
		<WaitingForBackend name={m.nav_imports()} />
	{:else}
		<QueryError error={query.error} retry={() => query.refetch()} />
	{/if}
{:else if item}
	<PageHeader {title}>
		{#snippet badge()}
			<StatusBadge view={stateView(item.state)} />
		{/snippet}
		{#snippet actions()}
			{#if canCancel(item.state) && shell.can('developer')}
				<Button variant="outline" onclick={() => (cancelOpen = true)}>
					{m.import_cancel()}
				</Button>
			{/if}
		{/snippet}
		{#snippet meta()}
			<span>{m.import_started_by()} <ActorLabel actor={item.created_by} /></span>
			<RelativeTime iso={item.created_at} />
			{#if preview && previewHref}
				<span>
					{m.import_preview_label()}
					<a class="font-mono text-[13px] hover:text-foreground hover:underline" href={previewHref}>
						{preview.name}
					</a>
				</span>
			{:else if item.sources.length > 0 && item.state !== 'failed'}
				<span>{m.import_preview_gone()}</span>
			{/if}
		{/snippet}
	</PageHeader>

	<div class="grid grid-cols-[minmax(0,1fr)] gap-6">
		{#if !ended}
			<ImportSteps state={item.state} />
		{/if}

		{#if running}
			<p
				class="flex items-start gap-2 rounded-lg border border-line bg-sheet px-5 py-3.5 text-sm shadow-(--elev-sm)"
				data-surface="card"
				role="status"
			>
				<LoaderIcon class="mt-0.5 size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
				<span>
					{m.import_running_note({ preview: preview?.name ?? m.import_preview_fallback() })}
				</span>
			</p>
		{:else if item.state === 'failed'}
			<div class="notice notice-danger grid gap-1.5 text-sm" role="alert">
				<p class="font-medium">{m.import_failed_title()}</p>
				{#if item.error}
					<p>{errorText(item.error.code, false)}</p>
					{#if item.error.message}
						<p class="font-mono text-[12.5px] break-words text-gray-11">{item.error.message}</p>
					{/if}
				{/if}
				<p class="text-gray-11">
					{preview
						? m.import_failed_preview_stays({ preview: preview.name })
						: m.import_failed_nothing_kept()}
				</p>
				<div><Button href={back} size="sm" variant="outline">{m.import_start_new()}</Button></div>
			</div>
		{:else if item.state === 'canceled'}
			<div
				class="grid gap-1.5 rounded-lg border border-line bg-sheet px-5 py-3.5 text-sm shadow-(--elev-sm)"
				data-surface="card"
				role="status"
			>
				<p class="font-medium">{m.import_canceled_title()}</p>
				<p class="text-gray-11">{m.import_canceled_note()}</p>
			</div>
		{:else if item.state === 'expired'}
			<div
				class="grid gap-1.5 rounded-lg border border-line bg-sheet px-5 py-3.5 text-sm shadow-(--elev-sm)"
				data-surface="card"
				role="status"
			>
				<p class="font-medium">{m.import_expired_title()}</p>
				<p class="text-gray-11">{m.import_expired_note()}</p>
				<div><Button href={back} size="sm" variant="outline">{m.import_start_new()}</Button></div>
			</div>
		{:else if item.state === 'ready' && item.request_cutover && item.report.verification?.passed === false}
			<p class="notice text-sm">
				{m.import_agent_no_cutover()}
			</p>
		{/if}

		{#if !running && !ended}
			<CutoverPanel
				{item}
				workspace={ws}
				canRequest={shell.can('developer')}
				canApprove={shell.can('admin')}
			/>
		{/if}
		{#if item.report.cutover?.sessions?.looks}
			<SourceCard
				importId={item.id}
				looks={item.report.cutover.sessions.looks}
				canErase={shell.can('developer')}
			/>
		{/if}

		{#if item.report.verification}
			<VerificationCard verification={item.report.verification} />
		{/if}
		{#if item.report.database}
			<DatabaseReport
				database={item.report.database}
				dataApi={to.database(ws.slug, project.id, production, 'settings')}
			/>
		{/if}
		{#if item.report.auth}
			<UsersReport auth={item.report.auth} signIn={to.workspaceAuth(ws.slug)} />
		{/if}
		{#if item.report.vercel}
			<VercelReport vercel={item.report.vercel} />
		{/if}
	</div>

	<ConfirmDialog
		bind:open={cancelOpen}
		title={m.import_cancel_title()}
		description={item.state === 'awaiting_approval'
			? m.import_cancel_description_pending()
			: m.import_cancel_description()}
		confirmLabel={m.import_cancel_confirm()}
		onConfirm={cancel}
	/>
{/if}
