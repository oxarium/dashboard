<script lang="ts">
	import { cn } from '#lib/utils.js';

	/**
	 * On/off that applies at once. Name it with `label` or point `labelledby` at visible text.
	 * `reason` says why it cannot be pressed now (a role, a pending change): the switch stays
	 * reachable by keyboard, shows the reason on hover and reads it out, and does nothing.
	 */
	let {
		checked,
		onchange,
		disabled = false,
		reason,
		label,
		labelledby,
		describedby,
		class: className
	}: {
		checked: boolean;
		onchange: (checked: boolean) => void;
		disabled?: boolean;
		reason?: string | undefined;
		label?: string;
		labelledby?: string;
		describedby?: string | undefined;
		class?: string;
	} = $props();

	const id = $props.id();
	const blocked = $derived(disabled && Boolean(reason));
	const described = $derived(
		[describedby, blocked ? `${id}-reason` : undefined].filter(Boolean).join(' ') || undefined
	);
</script>

<button
	type="button"
	role="switch"
	aria-checked={checked}
	aria-label={label}
	aria-labelledby={labelledby}
	aria-describedby={described}
	aria-disabled={blocked ? 'true' : undefined}
	disabled={disabled && !blocked}
	data-tooltip={blocked ? reason : undefined}
	class={cn(
		'relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors outline-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 motion-reduce:transition-none',
		// Off is still a visible control: 3:1 against the card in both themes.
		checked ? 'bg-primary' : 'bg-gray-9',
		className
	)}
	onclick={() => {
		if (!disabled) onchange(!checked);
	}}
>
	<span
		class={cn(
			'pointer-events-none block size-[18px] rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none',
			checked ? 'translate-x-[19px]' : 'translate-x-[3px]'
		)}
	></span>
	{#if blocked}<span id="{id}-reason" class="sr-only">{reason}</span>{/if}
</button>
