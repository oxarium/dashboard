<script lang="ts">
	import { hasCode, type ComposeFinding } from '#lib/api/errors.js';
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { scrollFocus } from '#lib/components/common/scroll-focus.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import AddToProject from '#lib/features/addons/AddToProject.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { projectNamesQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { getLocale } from '#lib/i18n/locale.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import AppAnswers from './AppAnswers.svelte';
	import AppLogo from './AppLogo.svelte';
	import AppPlan from './AppPlan.svelte';
	import Findings from './Findings.svelte';
	import { appQuery, checkQuery, installApp } from './api';
	import { openInstalled } from './install';
	import { answers, freeName, questionsIn, textsIn, unanswered } from './model';

	/**
	 * One app of the catalogue: what it is, what an install makes, and the one button. Nothing has
	 * to be typed for most apps, so the button works from the first moment. What gives a project
	 * something, such as Redis, is added to one instead, and only that when it has no page of its
	 * own.
	 */
	let { slug }: { slug: string } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const app = createQuery(() => appQuery(slug));
	const canInstall = $derived(shell.can('developer') && app.data?.alone !== false);
	const canAdd = $derived(
		shell.has('addons') && shell.can('admin') && (app.data?.gives.length ?? 0) > 0
	);
	const texts = $derived(textsIn(app.data?.translations, getLocale()));
	const projects = createQuery(() => ({ ...projectNamesQuery(ws.id), enabled: canInstall }));

	let typed = $state<string | null>(null);
	let values = $state<Record<string, string>>({});
	let managed = $state<Record<string, boolean>>({});
	const proposed = $derived(
		app.data ? freeName(app.data.name, projects.data ? [...projects.data.values()] : []) : ''
	);
	const name = $derived(typed ?? proposed);
	const check = createQuery(() => ({
		...checkQuery(ws.id, { slug, managed: { ...managed } }),
		enabled: canInstall && app.data !== undefined
	}));
	// The memory has its own place among the facts, and an answer is asked for by the form.
	const notes = $derived(
		(check.data?.notes ?? []).filter((note) => note.code !== 'too_much_memory')
	);

	let refused = $state.raw<readonly ComposeFinding[]>([]);
	/** What the last press of the button was refused for, or what is known to stand in its way. */
	const blocked = $derived(
		refused.length > 0
			? refused
			: (check.data?.errors ?? []).filter((one) => one.code !== 'needs_answer')
	);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const questions = app.data?.questions ?? [];
		const missing: Record<string, string> = Object.fromEntries(
			unanswered(questions, values).map((one) => [`values.${one.name}`, m.field_required()])
		);
		if (!name.trim()) missing.name = m.field_required();
		if (!form.setFields(missing)) return;
		refused = [];
		await form.run(
			async () => {
				const installed = await installApp(ws.id, {
					slug,
					name: name.trim(),
					values: answers([...questions, ...(check.data?.variables ?? [])], values),
					managed: { ...managed }
				});
				await openInstalled(ws, installed);
			},
			{
				onError: (error) => {
					refused = error.findings;
					if (error.code !== 'name_taken') return false;
					form.fields = { name: error.message };
					return true;
				}
			}
		);
	}

	const MIB = 1024 * 1024;
	const TERM = 'text-[13px] leading-5 text-gray-11';
	const LINK =
		'rounded-sm underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring';
</script>

{#if app.isError}
	<PageHeader title={m.nav_apps()} back={{ href: to.apps(ws.slug), label: m.nav_apps() }} />
	{#if hasCode(app.error, 'not_found')}
		<EmptyState title={m.apps_gone()} icon="layout-grid">
			{#snippet action()}
				<Button variant="outline" href={to.apps(ws.slug)}>{m.nav_apps()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<QueryError error={app.error} retry={() => app.refetch()} />
	{/if}
{:else}
	<PageHeader
		title={app.data?.name ?? m.nav_apps()}
		{...app.data ? { lead: texts.description ?? app.data.description } : {}}
		back={{ href: to.apps(ws.slug), label: m.nav_apps() }}
	>
		{#snippet mark()}
			{#if app.data}
				<AppLogo name={app.data.name} src={app.data.logo_url} class="size-16 rounded-xl p-2.5" />
			{:else}
				<Skeleton class="size-16 rounded-xl" />
			{/if}
		{/snippet}
		{#snippet meta()}
			{#if app.data}
				<a class={LINK} href={app.data.website} target="_blank" rel="noopener noreferrer">
					{m.apps_website()}
				</a>
				{#if app.data.docs}
					<a class={LINK} href={app.data.docs} target="_blank" rel="noopener noreferrer">
						{m.apps_docs()}
					</a>
				{/if}
				{#if app.data.source}
					<a class={LINK} href={app.data.source} target="_blank" rel="noopener noreferrer">
						{m.apps_source()}
					</a>
				{/if}
			{/if}
		{/snippet}
		{#snippet actions()}
			{#if canAdd}<AddToProject {slug} primary={!canInstall} />{/if}
			{#if canInstall}
				<Button type="submit" form="app-install" disabled={!app.data || form.pending}>
					{form.pending ? m.state_working() : m.apps_install()}
				</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#snippet composeFile()}
		{#if app.data}
			{@const file = app.data.compose}
			<Card title="docker-compose.yml" flush class="min-w-0 lg:col-span-full">
				{#snippet actions()}
					<div class="flex items-center gap-2">
						{#if canInstall}
							<Button
								size="sm"
								variant="outline"
								href={withQuery(to.appsCompose(ws.slug), { from: slug })}
							>
								{m.apps_change_first()}
							</Button>
						{/if}
						<CopyButton value={file} />
					</div>
				{/snippet}
				<pre
					use:scrollFocus={'docker-compose.yml'}
					class="max-h-[28rem] overflow-auto rounded-b-lg px-5 py-4 font-mono text-[13px] leading-5 [tab-size:2] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">{file}</pre>
			</Card>
		{/if}
	{/snippet}
	{#if canInstall}
		<div class="grid items-start gap-6 lg:grid-cols-2">
			<Card title={m.nav_settings()}>
				{#if app.data}
					<form id="app-install" bind:this={formEl} onsubmit={submit} novalidate>
						<AppAnswers
							bind:name={() => name, (value) => (typed = value)}
							bind:values
							bind:managed
							questions={questionsIn(app.data.questions, app.data.translations, getLocale())}
							check={check.data}
							{form}
						/>
						<!-- Enter in a field installs; the button to press stands in the header. -->
						<button type="submit" class="sr-only" tabindex="-1" aria-hidden="true"></button>
					</form>
				{:else}
					<div class="grid gap-3" aria-busy="true">
						<Skeleton class="h-4 w-20" /><Skeleton class="h-9 w-full" />
					</div>
				{/if}
			</Card>
			<div class="grid gap-6">
				<Card title={m.apps_creates()}>
					{#if check.isError}
						<QueryError error={check.error} retry={() => check.refetch()} />
					{:else}
						<AppPlan check={check.data} pending={check.isFetching} />
					{/if}
				</Card>
				{#if blocked.length > 0}
					<Card title={m.apps_blocked()} flush>
						<Findings findings={blocked} tone="error" />
					</Card>
				{/if}
				{#if notes.length > 0}
					<Card title={m.apps_differs()} flush>
						<Findings findings={notes} tone="note" />
					</Card>
				{/if}
			</div>
			{@render composeFile()}
		</div>
	{:else}
		<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
			<div class="grid min-w-0">{@render composeFile()}</div>
			{#if app.data}
				<Card title={m.apps_creates()}>
					<dl class="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
						{#if app.data.gives.length > 0}
							<dt class={TERM}>{m.nav_variables()}</dt>
							<dd class="grid gap-1 font-mono text-[13px]" data-testid="app-gives">
								{#each app.data.gives as key (key)}<span class="truncate">{key}</span>{/each}
							</dd>
						{/if}
						<dt class={TERM}>{m.compute_memory()}</dt>
						<dd class="tabular-nums">{bytes(app.data.memory_mb * MIB)}</dd>
						{#if app.data.download_bytes !== null}
							<dt class={TERM}>{m.apps_download()}</dt>
							<dd class="tabular-nums">{bytes(app.data.download_bytes)}</dd>
						{/if}
					</dl>
				</Card>
			{/if}
		</div>
	{/if}
{/if}
