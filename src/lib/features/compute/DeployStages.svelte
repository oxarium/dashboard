<script lang="ts">
	import { cn } from '#lib/utils.js';
	import type { Deployment, DeploymentStatus } from './api';
	import { STAGE_LABEL, stageIndex, stagesOf } from './status';

	/**
	 * Where a deployment is on its way: queued → building → migrating → releasing → ready. An app
	 * from a compose file has nothing to build and nothing to migrate.
	 */
	let {
		status,
		source,
		labels = false,
		class: className = ''
	}: {
		status: DeploymentStatus;
		source: Deployment['source']['type'];
		labels?: boolean;
		class?: string;
	} = $props();

	const stages = $derived(stagesOf(source));
	const at = $derived(stageIndex(status, stages));
	const waiting = $derived(status === 'awaiting_approval' || status === 'awaiting_upload');
</script>

<ol class={cn('flex gap-1', className)} aria-hidden={labels ? undefined : 'true'}>
	{#each stages as stage, i (stage)}
		{@const done = at > i || status === 'ready'}
		{@const current = at === i && status !== 'ready'}
		<li class="grid min-w-0 flex-1 gap-1.5" aria-current={current ? 'step' : undefined}>
			<span class="relative h-1 overflow-hidden rounded-full bg-gray-4">
				<span
					class={cn(
						'absolute inset-y-0 left-0 rounded-full transition-[width] duration-500',
						done ? 'w-full bg-accent-9' : current ? 'w-1/2' : 'w-0',
						current && (waiting ? 'bg-warning-solid' : 'bg-accent-9 motion-safe:animate-pulse')
					)}
				></span>
			</span>
			{#if labels}
				<span
					class={cn(
						'truncate text-xs',
						current ? 'font-medium text-foreground' : done ? 'text-gray-11' : 'text-gray-10'
					)}
				>
					{STAGE_LABEL[stage]()}
				</span>
			{/if}
		</li>
	{/each}
</ol>
