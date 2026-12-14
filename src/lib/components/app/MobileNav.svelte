<script lang="ts">
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import Logo from './Logo.svelte';
	import type { Rail as RailNav } from '#lib/features/shell/nav.js';
	import Rail from './Rail.svelte';

	/** The rail in a drawer, for screens too narrow to keep it open. */
	let {
		open = $bindable(false),
		nav,
		pending = 0
	}: { open?: boolean; nav: RailNav; pending?: number } = $props();
	const shell = useShell();
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="left" class="w-72 gap-0 bg-canvas p-0">
		<Sheet.Header class="flex-row items-center gap-2.5 px-4 py-3.5">
			<Logo size={24} />
			<Sheet.Title class="truncate text-sm">
				{shell.project?.name ?? nav.place?.label ?? shell.workspace?.name ?? m.app_name()}
			</Sheet.Title>
		</Sheet.Header>
		<Rail {nav} {pending} pinned class="flex-1" onnavigate={() => (open = false)} />
	</Sheet.Content>
</Sheet.Root>
