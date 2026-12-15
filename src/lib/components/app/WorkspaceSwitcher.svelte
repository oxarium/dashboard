<script lang="ts">
	import { patient } from '#lib/patient.js';
	import { goto } from '$app/navigation';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { SWITCHER_TRIGGER, named, switcherContent } from './triggers.svelte';

	let { open = $bindable(false) }: { open?: boolean } = $props();
	const shell = useShell();
	let creating = $state(false);
	let wanted = $state(false);
	const loadDialog = patient(() => import('./CreateWorkspaceDialog.svelte'), true);
</script>

<DropdownMenu.Root bind:open>
	<DropdownMenu.Trigger
		class={SWITCHER_TRIGGER}
		aria-label={named(m.switcher_workspace(), shell.workspace?.name)}
	>
		{@render switcherContent(shell.workspace ? undefined : m.switcher_workspace())}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="start" class="w-64">
		<DropdownMenu.Group>
			<DropdownMenu.GroupHeading>{m.switcher_workspaces()}</DropdownMenu.GroupHeading>
			{#each shell.workspaces as ws (ws.id)}
				<DropdownMenu.Item onSelect={() => goto(to.workspace(ws.slug))}>
					<span class="truncate">{ws.name}</span>
					{#if ws.id === shell.workspace?.id}
						<CheckIcon class="ml-auto" aria-label={m.switcher_current()} />
					{/if}
				</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Group>
		<DropdownMenu.Separator />
		{#if shell.cloud}
			<DropdownMenu.Item onSelect={() => goto(to.workspaces())}>
				{m.workspaces_all()}
			</DropdownMenu.Item>
		{/if}
		<DropdownMenu.Item
			onSelect={() => {
				// On the cloud a workspace starts on a plan: that is a page, not a dialog.
				if (shell.cloud) return void goto(to.newWorkspace());
				wanted = true;
				creating = true;
			}}
		>
			<PlusIcon aria-hidden="true" />
			{m.workspace_create_title()}
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>

{#if wanted}
	{#await loadDialog() then { default: CreateWorkspaceDialog }}
		<CreateWorkspaceDialog bind:open={creating} />
	{/await}
{/if}
