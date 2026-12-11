<script lang="ts">
	import type { SystemWorkload } from '#lib/api/types.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import MinusIcon from '@lucide/svelte/icons/minus';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { onDestroy } from 'svelte';
	import { refreshFleet, updateWorkload } from './api';
	import { actionFailed } from './feedback';
	import { MAX_REPLICAS } from './workload-form';

	/**
	 * Scale in place. Clicks are gathered for a moment and sent as one change, so going from 1 to
	 * 4 is one request, not three.
	 */
	let { workload }: { workload: SystemWorkload } = $props();

	let wanted = $state<number | null>(null);
	let saving = $state(false);
	const shown = $derived(wanted ?? workload.replicas);
	let timer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(timer));

	function step(delta: number) {
		const next = Math.min(MAX_REPLICAS, Math.max(0, shown + delta));
		if (next === shown) return;
		wanted = next;
		clearTimeout(timer);
		timer = setTimeout(() => void commit(), 600);
	}

	async function commit() {
		const replicas = wanted;
		if (replicas === null || saving) return;
		if (replicas === workload.replicas) {
			wanted = null;
			return;
		}
		saving = true;
		try {
			await updateWorkload(workload.id, { replicas });
			await refreshFleet();
		} catch (error) {
			actionFailed(error);
		} finally {
			saving = false;
			// A click during the request starts another round with the latest number.
			if (wanted === replicas) wanted = null;
			else if (wanted !== null) timer = setTimeout(() => void commit(), 0);
		}
	}
</script>

<div class="inline-flex items-center gap-1" role="group" aria-label={m.field_replicas()}>
	<Button
		variant="ghost"
		size="icon-sm"
		aria-label={m.workload_scale_down({ name: workload.name })}
		disabled={shown <= 0}
		onclick={() => step(-1)}
	>
		<MinusIcon aria-hidden="true" />
	</Button>
	<output
		class="min-w-6 text-center tabular-nums {wanted !== null ? 'text-accent-text' : ''}"
		aria-live="polite"
	>
		{shown}
	</output>
	<Button
		variant="ghost"
		size="icon-sm"
		aria-label={m.workload_scale_up({ name: workload.name })}
		disabled={shown >= MAX_REPLICAS}
		onclick={() => step(1)}
	>
		<PlusIcon aria-hidden="true" />
	</Button>
</div>
