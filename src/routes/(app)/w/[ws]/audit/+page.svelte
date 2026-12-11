<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import AuditLog from '#lib/features/audit/AuditLog.svelte';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createInfiniteQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const projects = createInfiniteQuery(() => ({
		...projectsQuery(ws.id),
		enabled: shell.has('projects')
	}));
	const projectList = $derived(projects.data?.pages.flatMap((p) => p.data) ?? []);
</script>

<PageHeader title={m.nav_audit()} />

{#key ws.id}
	<AuditLog scope={{ kind: 'workspace', workspaceId: ws.id }} projects={projectList} />
{/key}
