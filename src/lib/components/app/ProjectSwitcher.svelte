<script lang="ts">
	import { goto } from '$app/navigation';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { createInfiniteQuery } from '@tanstack/svelte-query';
	import { SWITCHER_TRIGGER, named, switcherContent } from './triggers.svelte';

	const shell = useShell();
	let { open = $bindable(false) }: { open?: boolean } = $props();
	const ws = $derived(shell.workspace!);
	// Loaded when the menu opens (or already cached from the projects page).
	const projects = createInfiniteQuery(() => ({ ...projectsQuery(ws.id), enabled: open }));
	const list = $derived(projects.data?.pages.flatMap((p) => p.data) ?? []);
</script>

<DropdownMenu.Root bind:open>
	<DropdownMenu.Trigger
		class={SWITCHER_TRIGGER}
		aria-label={named(m.switcher_project(), shell.project?.name)}
	>
		{@render switcherContent(shell.project?.name ?? m.switcher_project(), !shell.project)}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="start" class="max-h-96 w-64">
		<DropdownMenu.Group>
			<DropdownMenu.GroupHeading>{m.nav_projects()}</DropdownMenu.GroupHeading>
			{#if projects.isPending}
				<DropdownMenu.Item disabled>{m.state_loading()}</DropdownMenu.Item>
			{:else if list.length === 0}
				<DropdownMenu.Item disabled>{m.projects_empty()}</DropdownMenu.Item>
			{/if}
			{#each list as project (project.id)}
				<DropdownMenu.Item onSelect={() => goto(to.project(ws.slug, project.id))}>
					<span class="truncate">{project.name}</span>
					{#if project.id === shell.project?.id}
						<CheckIcon class="ml-auto" aria-label={m.switcher_current()} />
					{/if}
				</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Group>
		<DropdownMenu.Separator />
		<DropdownMenu.Item onSelect={() => goto(to.projects(ws.slug))}>
			{m.switcher_all_projects()}
		</DropdownMenu.Item>
		{#if shell.can('developer')}
			<DropdownMenu.Item onSelect={() => goto(withQuery(to.projects(ws.slug), { create: '1' }))}>
				<PlusIcon aria-hidden="true" />
				{m.projects_create()}
			</DropdownMenu.Item>
		{/if}
	</DropdownMenu.Content>
</DropdownMenu.Root>
