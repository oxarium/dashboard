<script lang="ts">
	import type { Project } from '#lib/api/types.js';
	import { servicesQuery } from '#lib/features/compute/api.js';
	import { projectSummaryQuery } from '#lib/features/projects/summary.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import BackupsView from './BackupsView.svelte';
	import { projectAppQuery, refreshApp } from './api';
	import { appDisks } from './backups';

	/** The backups of a project that is an app: it runs in one environment, its production. */
	let { project, environmentId }: { project: Project; environmentId: string } = $props();

	const shell = useShell();
	const app = createQuery(() => projectAppQuery(project.id));
	const summary = createQuery(() => projectSummaryQuery(project.id, environmentId));
	const services = createQuery(() => servicesQuery(environmentId));
</script>

<BackupsView
	holder={appDisks(project.id)}
	name={project.app?.name ?? project.name}
	production
	services={services.data}
	mayStart={shell.can('developer')}
	serving={summary.data?.compute?.active_deployment?.id ?? null}
	database={shell.workspace && app.data?.databases.some((one) => one.shared)
		? to.appsDatabase(shell.workspace.slug)
		: undefined}
	refresh={() => refreshApp(project.id, environmentId)}
/>
