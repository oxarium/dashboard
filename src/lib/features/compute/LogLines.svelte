<script lang="ts">
	import { clock, dateTime } from '#lib/i18n/format.js';
	import { cn } from '#lib/utils.js';
	import type { LogLine } from './api';
	import { lineKeys, STREAM } from './status';

	/**
	 * Log lines as the app printed them. Errors carry a word as well as a colour; platform and
	 * build lines are set apart so the app's own output stays readable.
	 */
	let {
		lines,
		showService = false,
		class: className = ''
	}: { lines: LogLine[]; showService?: boolean; class?: string } = $props();
	const keys = $derived(lineKeys(lines));
</script>

<ol class={cn('font-mono text-[12.5px] leading-5', className)}>
	{#each lines as line, i (keys[i])}
		<li
			class={cn(
				'flex gap-3 px-(--log-edge,1rem) py-px hover:bg-gray-3',
				line.stream === 'stderr' && 'bg-danger-subtle/60 hover:bg-danger-subtle'
			)}
		>
			<time datetime={line.ts} data-tooltip={dateTime(line.ts)} class="shrink-0 text-gray-11">
				{clock(line.ts)}
			</time>
			{#if showService && line.service_name}
				<span class="w-16 shrink-0 truncate text-gray-11 max-sm:hidden">{line.service_name}</span>
			{/if}
			<span class="min-w-0 flex-1 break-words whitespace-pre-wrap">
				{#if line.stream !== 'stdout'}
					<span
						class={cn(
							'mr-1.5 rounded px-1 text-[11px] font-medium',
							line.stream === 'stderr'
								? 'bg-danger-subtle text-danger-text'
								: 'bg-gray-3 text-gray-11'
						)}
					>
						{STREAM[line.stream]()}
					</span>
				{/if}{line.line}
			</span>
		</li>
	{/each}
</ol>
