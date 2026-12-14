<script lang="ts">
	import { cn } from '#lib/utils.js';
	import type { StatusView, Tone } from './status';

	/**
	 * A state: a dot and its word. The dot's colour is the state (moss alive, amber waiting, red
	 * broken); what is asleep or over has a hollow one, and what is on its way a hollow one that
	 * breathes. `hang` puts the dot in the gutter of the row the badge is in, left of the edge.
	 */
	let {
		view,
		compact = false,
		hang = false,
		class: className
	}: {
		view: StatusView;
		/** Dot only (dense navigation); the label stays for screen readers and on hover. */
		compact?: boolean;
		hang?: boolean;
		class?: string;
	} = $props();

	const DOTS: Record<Tone, string> = {
		success: 'text-moss',
		warning: 'text-amber',
		danger: 'text-red',
		neutral: 'dot-hollow text-gray-9',
		progress: 'dot-hollow text-gray-11 motion-safe:animate-pulse',
		idle: 'dot-hollow text-gray-9'
	};
	const WORDS: Record<Tone, string> = {
		success: '',
		warning: '',
		danger: 'text-danger-text',
		neutral: 'text-gray-11',
		progress: '',
		idle: 'text-gray-11'
	};
</script>

<span
	class={cn(
		'inline-flex items-center gap-2 text-[13px] whitespace-nowrap',
		WORDS[view.tone],
		className
	)}
	data-tooltip={compact ? view.label : undefined}
>
	<span class={cn('dot', DOTS[view.tone], hang && 'hang')} aria-hidden="true"></span>
	{#if compact}<span class="sr-only">{view.label}</span>{:else}{view.label}{/if}
</span>
