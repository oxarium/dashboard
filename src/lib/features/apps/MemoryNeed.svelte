<script lang="ts">
	import { bytes } from '#lib/features/fleet/units.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { AppCheck } from './api';

	/**
	 * What something takes of the server's memory in normal use, and what is free there. More than
	 * is there is said in ochre; it forbids nothing.
	 */
	let { check }: { check: Pick<AppCheck, 'memory_mb' | 'memory_free_mb'> } = $props();

	const MIB = 1024 * 1024;
	const free = $derived(check.memory_free_mb ?? null);
	const short = $derived(check.memory_mb !== null && free !== null && check.memory_mb > free);
</script>

{#if check.memory_mb !== null}
	<span class={['tabular-nums', short && 'text-warning-text']} data-testid="app-memory">
		{bytes(check.memory_mb * MIB)}
		{#if free !== null}
			{@const size = bytes(Math.max(0, free) * MIB)}
			<span class={short ? '' : 'text-gray-11'}>
				({short ? m.apps_memory_short({ free: size }) : m.apps_memory_free({ free: size })})
			</span>
		{/if}
	</span>
{/if}
