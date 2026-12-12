<script lang="ts">
	import { cn } from '#lib/utils.js';
	import CircleIcon from '@lucide/svelte/icons/circle';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleDashedIcon from '@lucide/svelte/icons/circle-dashed';
	import LoaderIcon from '@lucide/svelte/icons/loader';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import OctagonXIcon from '@lucide/svelte/icons/octagon-x';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import type { StatusView, Tone } from './status';

	/** Text plus a shape per tone, so state never depends on color alone. */
	let {
		view,
		compact = false,
		class: className
	}: {
		view: StatusView;
		/** Icon only (dense navigation); the label stays for screen readers and on hover. */
		compact?: boolean;
		class?: string;
	} = $props();

	const ICONS: Record<Tone, typeof CircleIcon> = {
		success: CircleCheckIcon,
		warning: TriangleAlertIcon,
		danger: OctagonXIcon,
		neutral: CircleDashedIcon,
		progress: LoaderIcon,
		idle: MoonIcon
	};
	const TONES: Record<Tone, string> = {
		success: 'text-success-text',
		warning: 'text-warning-text',
		danger: 'text-danger-text',
		neutral: 'text-gray-11',
		progress: 'text-accent-text',
		idle: 'text-gray-11'
	};
	const Icon = $derived(ICONS[view.tone]);
</script>

<span
	class={cn(
		'inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap',
		TONES[view.tone],
		className
	)}
	data-tooltip={compact ? view.label : undefined}
>
	<Icon
		class={cn('size-3.5 shrink-0', view.tone === 'progress' && 'motion-safe:animate-spin')}
		aria-hidden="true"
	/>
	{#if compact}<span class="sr-only">{view.label}</span>{:else}{view.label}{/if}
</span>
