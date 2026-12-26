<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { AppFinding } from './api';
	import { inOrder } from './model';
	import { findingText } from './words';

	/**
	 * What a compose file asks for and does not get: which service, one sentence, and its line.
	 * With `online` (the editor is beside it) the line is a button that goes there.
	 */
	let {
		findings,
		tone,
		online
	}: {
		findings: readonly AppFinding[];
		/** `error`: it cannot be installed like this. `note`: it is done differently. */
		tone: 'error' | 'note';
		online?: (line: number) => void;
	} = $props();

	const list = $derived(inOrder(findings));
</script>

<ul class="rows text-sm" data-testid="app-{tone}s">
	{#each list as finding, i (i)}
		<li class="row items-start gap-3 py-2.5">
			<span class={['mt-1.5 dot', tone === 'error' ? 'text-red' : 'text-amber']} aria-hidden="true"
			></span>
			<div class="min-w-0 flex-1">
				<p class={tone === 'error' ? 'text-danger-text' : ''}>{findingText(finding)}</p>
				{#if finding.service || finding.key}
					<p class="mt-0.5 truncate font-mono text-[13px] text-gray-11">
						{[finding.service, finding.key].filter(Boolean).join(' · ')}
					</p>
				{/if}
			</div>
			{#if finding.line}
				{@const line = finding.line}
				{#if online}
					<button
						type="button"
						class="shrink-0 rounded-sm text-[13px] text-gray-11 tabular-nums underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						onclick={() => online(line)}
					>
						{m.apps_line({ line })}
					</button>
				{:else}
					<span class="shrink-0 text-[13px] text-gray-11 tabular-nums">
						{m.apps_line({ line })}
					</span>
				{/if}
			{/if}
		</li>
	{/each}
</ul>
