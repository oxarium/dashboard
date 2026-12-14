<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { environmentPath, rememberEnvironment } from '#lib/features/shell/current-env.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { resolvePath, to, withQuery } from '#lib/routes.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import {
		ENVIRONMENT_TRIGGER,
		environmentContent,
		environmentKind,
		environmentLabel
	} from './triggers.svelte';

	let { open = $bindable(false) }: { open?: boolean } = $props();
	const shell = useShell();
	const env = $derived(shell.environment);
	const production = $derived(env?.kind === 'production');

	/** Same section, other environment; on a project-wide page only the choice changes. */
	function select(name: string) {
		const project = shell.project;
		if (!project || !env || name === env.name) return;
		rememberEnvironment(project.id, name);
		const target = environmentPath(page.url.pathname, env.name, name);
		if (target) void goto(resolvePath(target));
	}
</script>

<DropdownMenu.Root bind:open>
	<DropdownMenu.Trigger
		class={ENVIRONMENT_TRIGGER}
		aria-label={environmentLabel(env?.name, production)}
	>
		{@render environmentContent(env?.name ?? m.switcher_environment(), production)}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="start" class="w-60">
		<DropdownMenu.Group>
			<DropdownMenu.GroupHeading>{m.nav_environments()}</DropdownMenu.GroupHeading>
			{#each shell.environments as item (item.id)}
				<DropdownMenu.Item onSelect={() => select(item.name)}>
					<span class="truncate font-mono text-[13px]">{item.name}</span>
					{@render environmentKind(item.name, item.kind === 'production')}
					{#if item.id === env?.id}
						<CheckIcon class="ml-auto" aria-label={m.switcher_current()} />
					{/if}
				</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Group>
		{#if shell.workspace && shell.project}
			{@const settings = to.projectSettings(shell.workspace.slug, shell.project.id)}
			<DropdownMenu.Separator />
			{#if shell.can('developer') && shell.has('environments')}
				<DropdownMenu.Item onSelect={() => goto(withQuery(settings, { environment: '1' }))}>
					<PlusIcon aria-hidden="true" />
					{m.environments_create()}
				</DropdownMenu.Item>
			{/if}
			<DropdownMenu.Item onSelect={() => goto(settings)}>
				{m.switcher_manage_environments()}
			</DropdownMenu.Item>
		{/if}
	</DropdownMenu.Content>
</DropdownMenu.Root>
