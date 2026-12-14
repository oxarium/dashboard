<script lang="ts">
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { rail, RAIL_MODES, type RailMode } from '#lib/features/shell/rail.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import NavIcon from './NavIcon.svelte';

	/** The rail's three ways of taking room. Loaded when the control is first used. */
	let { open = $bindable(false) }: { open?: boolean } = $props();
	const LABELS: Record<RailMode, () => string> = {
		expanded: m.rail_expanded,
		collapsed: m.rail_collapsed,
		hover: m.rail_hover
	};
</script>

<DropdownMenu.Root bind:open>
	<DropdownMenu.Trigger
		class="mt-1 ml-1 flex size-8 shrink-0 items-center justify-center rounded-md text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-gray-3 aria-expanded:text-foreground"
		aria-label={m.rail_control()}
	>
		<NavIcon name="panel-left" class="size-4" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="start" side="top" class="w-48">
		<DropdownMenu.Group>
			<DropdownMenu.GroupHeading>{m.rail_control()}</DropdownMenu.GroupHeading>
			<DropdownMenu.RadioGroup value={rail.mode} onValueChange={(v) => rail.set(v as RailMode)}>
				{#each RAIL_MODES as mode (mode)}
					<DropdownMenu.RadioItem value={mode} closeOnSelect>
						{LABELS[mode]()}
					</DropdownMenu.RadioItem>
				{/each}
			</DropdownMenu.RadioGroup>
		</DropdownMenu.Group>
	</DropdownMenu.Content>
</DropdownMenu.Root>
