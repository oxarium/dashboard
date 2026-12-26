<script lang="ts">
	import type { Project } from '#lib/api/types.js';
	import { servicesQuery } from '#lib/features/compute/api.js';
	import { projectSummaryQuery } from '#lib/features/projects/summary.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { createQuery } from '@tanstack/svelte-query';
	import BackupsView from './BackupsView.svelte';
	import { refreshApp } from './api';
	import { appDisks } from './backups';

	/** The backups of a project that is an app: it runs in one environment, its production. */
	let { project, environmentId }: { project: Project; environmentId: string } = $props();

	const shell = useShell();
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
	refresh={() => refreshApp(project.id, environmentId)}
/>
