<script lang="ts">
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import type { Place } from '#lib/features/shell/nav.js';
	import { m } from '#lib/paraglide/messages.js';
	import Sidebar from './Sidebar.svelte';

	/** The sidebar in a sheet, for screens too narrow to keep it open. */
	let {
		open = $bindable(false),
		nav,
		pending = 0,
		firing = 0
	}: { open?: boolean; nav: Place; pending?: number; firing?: number } = $props();
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="left" class="w-64 gap-0 bg-canvas p-0">
		<Sheet.Header class="sr-only">
			<Sheet.Title>{m.nav_main_label()}</Sheet.Title>
		</Sheet.Header>
		<Sidebar {nav} {pending} {firing} class="flex-1" onnavigate={() => (open = false)} />
	</Sheet.Content>
</Sheet.Root>
