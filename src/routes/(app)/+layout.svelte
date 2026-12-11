<script lang="ts">
	import { page } from '$app/state';
	import AppShell from '#lib/components/app/AppShell.svelte';
	import { environmentsQuery } from '#lib/features/environments/api.js';
	import { projectQuery } from '#lib/features/projects/api.js';
	import { provideShell, Shell } from '#lib/features/shell/context.svelte.js';
	import { meQuery, metaQuery } from '#lib/features/workspace/api.js';
	import { createQuery } from '@tanstack/svelte-query';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const meta = createQuery(() => metaQuery());
	const me = createQuery(() => meQuery());
	const projectId = $derived(page.params.project);
	const project = createQuery(() => ({
		...projectQuery(projectId ?? ''),
		enabled: Boolean(projectId)
	}));
	const environments = createQuery(() => ({
		...environmentsQuery(projectId ?? ''),
		enabled: Boolean(projectId)
	}));

	const features = $derived(new Set(meta.data?.features ?? []));
	const workspace = $derived(me.data?.workspaces.find((w) => w.slug === page.params.ws));
	const envList = $derived(projectId ? (environments.data ?? []) : []);

	provideShell(
		new Shell(() => ({
			account: me.data!.account,
			workspaces: me.data?.workspaces ?? [],
			workspace,
			project: projectId ? project.data : undefined,
			environments: envList,
			environment: envList.find((e) => e.name === page.params.env),
			features
		}))
	);
</script>

{#if me.data}
	<AppShell>{@render children()}</AppShell>
{/if}
