<script lang="ts">
	import { page } from '$app/state';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import ComposePage from '#lib/features/apps/ComposePage.svelte';
	import { appQuery, appSourceQuery } from '#lib/features/apps/api.js';
	import { projectQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';

	/**
	 * `/apps/compose`: an own file from nothing, from an app of the catalogue (`?from=<slug>`), or
	 * the file an app was installed from (`?project=<id>`), to change it.
	 */
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const from = $derived(page.url.searchParams.get('from'));
	const projectId = $derived(page.url.searchParams.get('project'));

	const app = createQuery(() => ({
		...appQuery(from ?? ''),
		enabled: Boolean(from) && !projectId
	}));
	const project = createQuery(() => ({
		...projectQuery(projectId ?? ''),
		enabled: Boolean(projectId)
	}));
	const source = createQuery(() => ({
		...appSourceQuery(projectId ?? ''),
		enabled: Boolean(projectId)
	}));
	const wanted = $derived(projectId ? [project, source] : from ? [app] : []);
	const failed = $derived(wanted.find((one) => one.isError));
	const waiting = $derived(wanted.some((one) => one.isPending));
	const back = $derived({ href: to.apps(ws.slug), label: m.nav_apps() });
</script>

{#if !shell.has('apps')}
	<PillarUnavailable name={m.nav_apps()} />
{:else if failed}
	<PageHeader title={m.apps_own_file()} {back} />
	<QueryError error={failed.error} retry={() => failed.refetch()} />
{:else if waiting}
	<PageHeader title={m.apps_own_file()} {back} />
	<RowsSkeleton rows={6} columns={1} />
{:else if projectId && project.data && source.data}
	{#key projectId}
		<ComposePage
			title={m.apps_change_title({ name: project.data.name })}
			back={{ href: to.project(ws.slug, projectId), label: project.data.name }}
			initial={source.data}
			project={project.data}
			withoutBackup={page.url.searchParams.has('without_backup')}
		/>
	{/key}
{:else if from && app.data}
	{#key from}
		<ComposePage
			title={m.apps_own_file()}
			back={{ href: to.app(ws.slug, from), label: app.data.name }}
			initial={{ compose: app.data.compose, settings: app.data.settings, name: app.data.name }}
		/>
	{/key}
{:else}
	<ComposePage title={m.apps_own_file()} {back} />
{/if}
