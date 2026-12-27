<script lang="ts">
	import type { Project } from '#lib/api/types.js';
	import { servicesQuery } from '#lib/features/compute/api.js';
	import { projectSummaryQuery } from '#lib/features/projects/summary.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { createQuery } from '@tanstack/svelte-query';
	import BackupsView from './BackupsView.svelte';
	import { refreshApp } from './api';
	import { appDisks, ownDisks } from './backups';

	/** The backups of a project, an app or one whose own services have disks: those of production. */
	let { project, environmentId }: { project: Project; environmentId: string } = $props();

	const shell = useShell();
	const summary = createQuery(() => projectSummaryQuery(project.id, environmentId));
	const services = createQuery(() => servicesQuery(environmentId));
</script>

<BackupsView
	holder={project.app ? appDisks(project.id) : ownDisks(project.id, environmentId)}
	name={project.app?.name ?? project.name}
	production
	services={services.data}
	mayStart={shell.can('developer')}
	serving={summary.data?.compute?.active_deployment?.id ?? null}
	refresh={() => refreshApp(project.id, environmentId)}
/>
