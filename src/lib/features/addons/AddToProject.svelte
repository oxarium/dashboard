<script lang="ts">
	import { goto } from '$app/navigation';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Project } from '#lib/api/types.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { environmentsQuery } from '#lib/features/environments/api.js';
	import { allProjectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { createQuery } from '@tanstack/svelte-query';

	/**
	 * From the store into one of the workspace's projects: its services open with the dialog on
	 * it. A project that is an app itself takes nothing more.
	 */
	let { slug, primary }: { slug: string; primary: boolean } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const projects = createQuery(() => allProjectsQuery(ws.id));
	const own = $derived((projects.data ?? []).filter((one) => !one.app));

	async function open(project: Project) {
		try {
			const environments = await queryClient.ensureQueryData(environmentsQuery(project.id));
			const production = environments.find((one) => one.kind === 'production');
			if (!production) return;
			await goto(
				withQuery(to.compute(ws.slug, project.id, production.name, 'services'), { add: slug })
			);
		} catch (error) {
			toastFailure(error);
		}
	}
</script>

{#if own.length > 0}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant={primary ? 'default' : 'outline'}>
					{m.addon_to_project()}
					<ChevronDownIcon aria-hidden="true" />
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="max-h-80 min-w-52">
			{#each own as project (project.id)}
				<DropdownMenu.Item onSelect={() => open(project)}>{project.name}</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{:else if projects.data}
	<Button variant={primary ? 'default' : 'outline'} href={to.projects(ws.slug)}>
		{m.addon_to_project()}
	</Button>
{/if}
