<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import type { ImportState } from './api';
	import { STEP_LABEL, STEPS, stepIndex } from './status';

	/** Where an import is on its way from the source to production. */
	let { state }: { state: ImportState } = $props();

	const at = $derived(stepIndex(state));
	const waiting = $derived(state === 'awaiting_approval');
</script>

<ol
	class="grid grid-cols-7 gap-1.5 rounded-lg border border-line bg-sheet p-5 shadow-(--elev-sm)"
	data-surface="card"
	aria-label={m.import_steps_label()}
>
	{#each STEPS as step, i (step)}
		{@const done = at > i}
		{@const current = at === i}
		<li class="grid min-w-0 gap-1.5" aria-current={current ? 'step' : undefined}>
			<span class="relative h-1 overflow-hidden rounded-full bg-gray-4" aria-hidden="true">
				<span
					class={cn(
						'absolute inset-y-0 left-0 rounded-full transition-[width] duration-500',
						done ? 'w-full bg-accent-9' : current ? 'w-1/2' : 'w-0',
						current &&
							(waiting
								? 'bg-warning-solid'
								: step === 'ready'
									? 'w-full bg-accent-9'
									: 'bg-accent-9 motion-safe:animate-pulse')
					)}
				></span>
			</span>
			<span
				class={cn(
					'flex min-w-0 items-center gap-1 text-xs',
					current ? 'font-medium text-foreground' : 'text-gray-11'
				)}
			>
				{#if done}<CheckIcon class="size-3 shrink-0" aria-hidden="true" />{/if}
				<span class="truncate">{STEP_LABEL[step]()}</span>
				{#if done}<span class="sr-only">({m.import_step_done_sr()})</span>{/if}
			</span>
		</li>
	{/each}
</ol>
