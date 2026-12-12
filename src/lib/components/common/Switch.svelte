<script lang="ts">
	import { cn } from '#lib/utils.js';

	/** On/off that applies at once. Name it with `label` or point `labelledby` at visible text. */
	let {
		checked,
		onchange,
		disabled = false,
		label,
		labelledby,
		describedby,
		class: className
	}: {
		checked: boolean;
		onchange: (checked: boolean) => void;
		disabled?: boolean;
		label?: string;
		labelledby?: string;
		describedby?: string | undefined;
		class?: string;
	} = $props();
</script>

<button
	type="button"
	role="switch"
	aria-checked={checked}
	aria-label={label}
	aria-labelledby={labelledby}
	aria-describedby={describedby}
	{disabled}
	class={cn(
		'relative inline-flex h-6 w-10 shrink-0 items-center rounded-full shadow-[var(--well)] transition-colors outline-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none',
		// Off is still a visible control: 3:1 against the card in both themes.
		checked ? 'bg-primary' : 'bg-gray-9',
		className
	)}
	onclick={() => onchange(!checked)}
>
	<span
		class={cn(
			'pointer-events-none block size-[18px] rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none',
			checked ? 'translate-x-[19px]' : 'translate-x-[3px]'
		)}
	></span>
</button>
