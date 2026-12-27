<script lang="ts">
	import type { Project } from '#lib/api/types.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import LostDisks from './LostDisks.svelte';
	import RestoreRow from './RestoreRow.svelte';
	import { refreshApp } from './api';
	import { backupsQuery, lastGood, ownDisks, restoreUnderWay } from './backups';

	/**
	 * Services of a project stand still because their disks went with a lost server: how far these
	 * are on their way back, or what somebody can do about it.
	 */
	let {
		project,
		environmentId,
		production
	}: { project: Project; environmentId: string; production: boolean } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const holder = $derived(ownDisks(project.id, environmentId));
	// A preview has no backups.
	const stored = createQuery(() => ({ ...backupsQuery(holder), enabled: production }));
	const backups = $derived(stored.data ?? null);
	const known = $derived(!production || !stored.isPending);
	const refresh = () => refreshApp(project.id, environmentId);
</script>

{#if known && !(backups && restoreUnderWay(backups))}
	<LostDisks
		name={project.name}
		text={holder.emptyText?.()}
		backups={admin && backups && lastGood(backups)
			? to.projectBackups(shell.workspace!.slug, project.id)
			: undefined}
		may={shell.can('developer')}
		onempty={async () => {
			await holder.update({ empty_disks: true });
			await refresh();
		}}
	/>
{/if}
{#if backups}
	<RestoreRow {holder} name={project.name} {backups} lost may={admin} onchange={refresh} />
{/if}
