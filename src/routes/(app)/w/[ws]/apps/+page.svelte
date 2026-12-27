<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import type { Project } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import AppCells from '#lib/features/apps/AppCells.svelte';
	import { appQuery, appsQuery, type AppCategory } from '#lib/features/apps/api.js';
	import { categoriesOf, findApps, inGroups } from '#lib/features/apps/model.js';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { CATEGORIES, CATEGORY } from '#lib/features/apps/words.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';

	/**
	 * The app store: every app of the catalogue on one sheet, the popular ones first and then by what
	 * they are for, until somebody looks for one. An app opens on its own page, where one button
	 * installs it. The other way in is somebody's own compose file.
	 */
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const apps = createQuery(() => ({ ...appsQuery(), enabled: shell.has('apps') }));

	let search = $state('');
	let category = $state<AppCategory | ''>('');
	const shown = $derived(findApps(apps.data ?? [], search, category));
	const categories = $derived(categoriesOf(apps.data ?? [], CATEGORIES));
	// Looked for, the best match comes first: one list without groups.
	const groups = $derived(
		search.trim() || category ? [{ category: null, apps: shown }] : inGroups(shown, CATEGORIES)
	);
	const canInstall = $derived(shell.can('developer'));

	// The Postgres they share has a page as soon as there is an app that could be in it.
	const projects = createInfiniteQuery(() => ({
		...projectsQuery(ws.id),
		enabled: shell.has('apps')
	}));
	const installed = $derived(
		projects.data?.pages.some((page) => page.data.some((project: Project) => project.app)) ?? false
	);
</script>

{#if !shell.has('apps')}
	<PillarUnavailable name={m.nav_apps()} />
{:else}
	<PageHeader title={m.nav_apps()}>
		{#snippet actions()}
			{#if installed}
				<Button variant="outline" href={to.appsDatabase(ws.slug)}>{m.apps_postgres()}</Button>
			{/if}
			{#if canInstall}
				<Button variant="outline" href={to.appsCompose(ws.slug)}>{m.apps_own_file()}</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#if apps.isError}
		<QueryError error={apps.error} retry={() => apps.refetch()} />
	{:else}
		<Card
			title={m.apps_catalogue()}
			count={apps.data ? formatNumber(shown.length) : undefined}
			flush
			class="overflow-hidden"
		>
			{#snippet toolbar()}
				<Input
					type="search"
					class="w-full sm:w-72"
					aria-label={m.apps_search()}
					placeholder={m.apps_search()}
					bind:value={search}
				/>
				<Select.Root
					type="single"
					value={category}
					onValueChange={(value) => (category = value as AppCategory | '')}
				>
					<Select.Trigger aria-label={m.apps_category()} class="min-w-44 max-sm:w-full">
						{category ? CATEGORY[category]() : m.apps_category_all()}
					</Select.Trigger>
					<Select.Content>
						<Select.Item value="" label={m.apps_category_all()}>
							{m.apps_category_all()}
						</Select.Item>
						{#each categories as one (one)}
							<Select.Item value={one} label={CATEGORY[one]()}>{CATEGORY[one]()}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			{/snippet}

			{#if apps.isPending}
				<AppCells apps={undefined} />
			{:else if shown.length === 0}
				<div class="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-6 text-sm">
					<p class="min-w-0 flex-1 basis-48" role="status">{m.apps_none()}</p>
					{#if canInstall}
						<Button variant="outline" size="sm" href={to.appsCompose(ws.slug)}>
							{m.apps_own_file()}
						</Button>
					{/if}
				</div>
			{:else}
				<div data-testid="apps">
					{#each groups as group (group.category)}
						{#if group.category}
							<h3
								class="border-y border-line px-5 pt-6 pb-2.5 text-[11px] leading-4 font-medium tracking-[0.14em] text-gray-11 uppercase first:border-t-0"
							>
								{group.category === 'popular' ? m.apps_popular() : CATEGORY[group.category]()}
							</h3>
						{/if}
						<AppCells
							apps={group.apps}
							href={(app) => to.app(ws.slug, app.slug)}
							onintent={(app) => void queryClient.prefetchQuery(appQuery(app.slug))}
						/>
					{/each}
				</div>
			{/if}
		</Card>
	{/if}
{/if}
