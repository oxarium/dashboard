<script lang="ts">
	import { goto } from '$app/navigation';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import { environmentContent, environmentTrigger } from './triggers.svelte';

	let { open = $bindable(false) }: { open?: boolean } = $props();
	const shell = useShell();
	const env = $derived(shell.environment);
	const production = $derived(env?.kind === 'production');
</script>

<DropdownMenu.Root bind:open>
	<DropdownMenu.Trigger
		class={environmentTrigger(production, !env)}
		aria-label={m.switcher_environment()}
	>
		{@render environmentContent(env?.name ?? m.switcher_environment(), production)}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="start" class="w-60">
		<DropdownMenu.Group>
			<DropdownMenu.GroupHeading>{m.nav_environments()}</DropdownMenu.GroupHeading>
			{#each shell.environments as item (item.id)}
				<DropdownMenu.Item
					onSelect={() => goto(to.variables(shell.workspace!.slug, shell.project!.id, item.name))}
				>
					<span
						class={cn(
							'size-1.5 shrink-0 rounded-full',
							item.kind === 'production' ? 'bg-warning-text' : 'bg-gray-8'
						)}
						aria-hidden="true"
					></span>
					<span class="truncate font-mono text-[12.5px]">{item.name}</span>
					{#if item.kind === 'production'}
						<span class="text-xs text-warning-text">{m.env_kind_production()}</span>
					{/if}
					{#if item.id === env?.id}
						<CheckIcon class="ml-auto" aria-label={m.switcher_current()} />
					{/if}
				</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Group>
		<DropdownMenu.Separator />
		<DropdownMenu.Item onSelect={() => goto(to.project(shell.workspace!.slug, shell.project!.id))}>
			{m.switcher_manage_environments()}
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>
