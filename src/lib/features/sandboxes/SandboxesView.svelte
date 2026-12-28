<script lang="ts">
	import { goto } from '$app/navigation';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyGuide from '#lib/components/common/EmptyGuide.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { now } from '#lib/components/common/now.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { deploySettingsQuery } from '#lib/features/compute/deploys-api.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import NewSecretKey from '#lib/features/enduser/NewSecretKey.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime, formatNumber, relativeTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { untrack } from 'svelte';
	import { endedQuery, livingQuery, type Sandbox } from './api';
	import MadeBy from './MadeBy.svelte';
	import NewSandbox from './NewSandbox.svelte';
	import { imageName, labelsOf, MIB, sandboxView } from './words';

	/** The sandboxes of an environment: those that live, and under them those that are over. */
	let {
		environmentId,
		environmentName,
		making = $bindable(false)
	}: {
		environmentId: string;
		environmentName: string;
		/** The page's own button opens the dialog. */
		making?: boolean;
	} = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const living = createQuery(() => livingQuery(environmentId));
	const ended = createInfiniteQuery(() => endedQuery(environmentId));
	const over = $derived(ended.data?.pages.flatMap((page) => page.data) ?? []);
	const settings = createQuery(() => ({
		...deploySettingsQuery(project.id),
		enabled: shell.has('deploys')
	}));
	const off = $derived(settings.data?.sandboxes === 'off');
	const environment = $derived(shell.environments.find((one) => one.id === environmentId));

	// One that is gone from the first list has come into the second.
	const ids = $derived((living.data ?? []).map((one) => one.id).join());
	let seen: string | undefined;
	$effect(() => {
		const current = ids;
		if (seen !== undefined && seen !== current) untrack(() => void ended.refetch());
		seen = current;
	});

	const page = (sandbox: Sandbox) => to.sandbox(ws.slug, project.id, environmentName, sandbox.id);
	const COMMAND = `oxa sandbox run -- python3 -c 'print(6 * 7)'`;
</script>

{#if living.isPending || ended.isPending}
	<Card title={m.compute_status_running()} flush>
		<div class="px-5"><RowsSkeleton rows={2} columns={4} /></div>
	</Card>
{:else if living.isError || ended.isError}
	<QueryError
		error={living.error ?? ended.error}
		retry={() => {
			void living.refetch();
			void ended.refetch();
		}}
	/>
{:else}
	<div class="grid gap-6">
		{#if off}
			<EmptyState icon="container" title={m.sandbox_off()}>
				{#snippet action()}
					{#if shell.can('admin')}
						<Button variant="outline" href={to.projectSettings(ws.slug, project.id)}>
							{m.nav_settings()}
						</Button>
					{/if}
				{/snippet}
			</EmptyState>
		{:else if living.data.length > 0}
			<Card title={m.compute_status_running()} count={formatNumber(living.data.length)} flush>
				<ul class="rows" aria-label={m.compute_status_running()} data-testid="sandboxes-living">
					{#each living.data as sandbox (sandbox.id)}
						{@render row(sandbox)}
					{/each}
				</ul>
			</Card>
		{:else if over.length === 0}
			<EmptyGuide
				icon="container"
				title={m.sandbox_none()}
				note={m.sandbox_none_note()}
				code={COMMAND}
			/>
		{/if}
		<!-- Where sign-in is off this is the only place where its key is changed. -->
		{#if settings.data?.sandboxes === 'people_and_app' && environment && shell.can('admin')}
			<Card title={m.sandbox_app_title()} note={m.deploys_sandboxes_app_note()} flush>
				<div class="row border-b-0 text-sm">
					<span class="flex-1">{m.enduser_secret_key()}</span>
					<NewSecretKey projectId={project.id} {environment} />
				</div>
			</Card>
		{/if}
		{#if over.length > 0}
			<Card title={m.sandbox_over()} note={m.sandbox_over_note()} flush>
				<ul class="rows" aria-label={m.sandbox_over()} data-testid="sandboxes-ended">
					{#each over as sandbox (sandbox.id)}
						{@render row(sandbox)}
					{/each}
				</ul>
				{#if ended.hasNextPage}
					<div class="flex justify-center border-t border-line px-5 py-3">
						<Button
							variant="outline"
							size="sm"
							disabled={ended.isFetchingNextPage}
							onclick={() => ended.fetchNextPage()}
						>
							{m.action_load_more()}
						</Button>
					</div>
				{/if}
			</Card>
		{/if}
	</div>
{/if}

<!-- On a phone what it is has the first line, how it is and until when the second. -->
{#snippet row(sandbox: Sandbox)}
	{@const labels = labelsOf(sandbox)}
	<li class="row min-h-12 gap-x-4 text-[13px] max-sm:flex-wrap max-sm:gap-y-0 max-sm:py-2">
		<a
			href={page(sandbox)}
			class="grid min-w-0 flex-1 content-center gap-0.5 self-stretch py-2 outline-none focus-visible:underline focus-visible:underline-offset-4 max-sm:basis-full max-sm:py-0.5"
		>
			<span
				class={[
					'truncate font-mono',
					sandbox.state === 'ended' ? 'text-gray-11' : 'text-sm font-medium'
				]}
			>
				{imageName(sandbox.image)}
			</span>
			{#if labels.length > 0}
				<span class="truncate text-xs text-gray-11">{labels.join(', ')}</span>
			{/if}
		</a>
		<span class="w-32 shrink-0 truncate text-gray-11 max-md:hidden"><MadeBy {sandbox} /></span>
		<!-- What stands under "Running" runs: only the other states are said. -->
		<span class="flex w-40 shrink-0 max-sm:w-auto max-sm:flex-1">
			{#if sandbox.state !== 'running'}
				<StatusBadge view={sandboxView(sandbox)} />
			{:else}
				<span class="text-gray-11 sm:hidden">{bytes(sandbox.memory_mb * MIB)}</span>
			{/if}
		</span>
		<span class="w-16 shrink-0 text-right text-gray-11 tabular-nums max-lg:hidden">
			{bytes(sandbox.memory_mb * MIB)}
		</span>
		<span
			class="w-32 shrink-0 text-right whitespace-nowrap text-gray-11 tabular-nums max-sm:w-auto"
		>
			{#if sandbox.ended_at}
				<RelativeTime iso={sandbox.ended_at} />
			{:else if sandbox.ends_at}
				<time datetime={sandbox.ends_at} data-tooltip={dateTime(sandbox.ends_at)}>
					{m.sandbox_ends({
						when: relativeTime(sandbox.ends_at, now.current, undefined, 'narrow')
					})}
				</time>
			{/if}
		</span>
	</li>
{/snippet}

<NewSandbox bind:open={making} {environmentId} onmade={(sandbox) => goto(page(sandbox))} />
