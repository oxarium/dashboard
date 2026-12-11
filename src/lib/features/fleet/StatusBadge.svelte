<script lang="ts">
	import { cn } from '#lib/utils.js';
	import CircleIcon from '@lucide/svelte/icons/circle';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleDashedIcon from '@lucide/svelte/icons/circle-dashed';
	import LoaderIcon from '@lucide/svelte/icons/loader';
	import OctagonXIcon from '@lucide/svelte/icons/octagon-x';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import type { StatusView, Tone } from './status';

	/** Text plus a shape per tone, so state never depends on color alone. */
	let { view, class: className }: { view: StatusView; class?: string } = $props();

	const ICONS: Record<Tone, typeof CircleIcon> = {
		success: CircleCheckIcon,
		warning: TriangleAlertIcon,
		danger: OctagonXIcon,
		neutral: CircleDashedIcon,
		progress: LoaderIcon
	};
	const TONES: Record<Tone, string> = {
		success: 'text-success-text',
		warning: 'text-warning-text',
		danger: 'text-danger-text',
		neutral: 'text-gray-11',
		progress: 'text-accent-text'
	};
	const Icon = $derived(ICONS[view.tone]);
</script>

<span
	class={cn(
		'inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap',
		TONES[view.tone],
		className
	)}
>
	<Icon class="size-3.5 shrink-0" aria-hidden="true" />
	{view.label}
</span>
