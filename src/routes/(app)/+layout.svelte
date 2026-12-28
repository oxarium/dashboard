<script lang="ts">
	import { page } from '$app/state';
	import { hasCode } from '#lib/api/errors.js';
	import AppShell from '#lib/components/app/AppShell.svelte';
	import SessionPanel from '#lib/features/auth/SessionPanel.svelte';
	import { sessionPanel } from '#lib/features/auth/session-panel.svelte.js';
	import { environmentsQuery } from '#lib/features/environments/api.js';
	import { projectQuery } from '#lib/features/projects/api.js';
	import { provideShell, Shell } from '#lib/features/shell/context.svelte.js';
	import {
		currentEnvironment,
		rememberEnvironment
	} from '#lib/features/shell/current-env.svelte.js';
	import { pulse } from '#lib/features/shell/pulse.svelte.js';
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
	// Always one environment inside a project: the URL's, else the one last used there.
	const environment = $derived(currentEnvironment(projectId, envList, page.params.env));
	$effect(() => {
		if (projectId && page.params.env && environment?.name === page.params.env)
			rememberEnvironment(projectId, page.params.env);
	});

	provideShell(
		new Shell(() => ({
			account: me.data!.account,
			workspaces: me.data?.workspaces ?? [],
			workspace,
			project: projectId ? project.data : undefined,
			projectGone: Boolean(projectId) && hasCode(project.error, 'not_found'),
			environments: envList,
			environment,
			features,
			cloud: meta.data?.edition === 'cloud',
			disks: pulse.disks,
			cannotBuild: meta.data?.cannot_build ?? undefined,
			cannotSandbox: meta.data?.cannot_sandbox ?? undefined
		}))
	);
</script>

{#if me.data}
	<AppShell>{@render children()}</AppShell>
	{#if sessionPanel.open}<SessionPanel />{/if}
{/if}
