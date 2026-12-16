<script lang="ts">
	import { cn } from '#lib/utils.js';
	import type { StatusView, Tone } from './status';

	/**
	 * A state: a dot and its word. The dot's colour is the state (moss alive, amber waiting, red
	 * broken); what is asleep or over has a hollow one, and what is on its way a hollow one that
	 * breathes. `hang` puts the dot in the gutter of the row the badge is in, left of the edge;
	 * `pill` sets dot and word on a soft ground of the state's colour, for a row in a card.
	 */
	let {
		view,
		compact = false,
		hang = false,
		pill = false,
		class: className
	}: {
		view: StatusView;
		/** Dot only (dense navigation); the label stays for screen readers and on hover. */
		compact?: boolean;
		hang?: boolean;
		pill?: boolean;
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
	const PILLS: Record<Tone, string> = {
		success: 'bg-success-subtle text-success-text',
		warning: 'bg-warning-subtle text-warning-text',
		danger: 'bg-danger-subtle text-danger-text',
		neutral: 'bg-gray-3 text-gray-11',
		progress: 'bg-gray-3 text-gray-12',
		idle: 'bg-gray-3 text-gray-11'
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
		pill
			? ['h-6 gap-1.5 rounded-full px-2 text-xs font-medium', PILLS[view.tone]]
			: WORDS[view.tone],
		className
	)}
	data-tooltip={compact ? view.label : undefined}
>
	<span class={cn('dot', DOTS[view.tone], hang && 'hang')} aria-hidden="true"></span>
	{#if compact}<span class="sr-only">{view.label}</span>{:else}{view.label}{/if}
</span>
