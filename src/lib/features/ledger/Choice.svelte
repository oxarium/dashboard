<script lang="ts" generics="T extends string">
	import { cn } from '#lib/utils.js';

	/** One of a few options, side by side. Radios underneath: arrow keys move between them. */
	let {
		value = $bindable(),
		options,
		name,
		legend,
		hideLegend = false
	}: {
		value: T;
		options: readonly { value: T; label: string }[];
		name: string;
		legend: string;
		hideLegend?: boolean;
	} = $props();
</script>

<fieldset class="grid gap-1.5">
	<legend class={hideLegend ? 'sr-only' : 'mb-1.5 text-sm font-medium'}>{legend}</legend>
	<div class="inline-flex w-fit max-w-full flex-wrap gap-0.5 rounded-[11px] well p-[3px]">
		{#each options as option (option.value)}
			<label
				class={cn(
					'inline-flex h-7 cursor-pointer items-center rounded-lg border border-transparent px-3 text-[13px] text-gray-11 has-focus-visible:ring-2 has-focus-visible:ring-ring',
					value === option.value &&
						'border-line bg-card font-medium text-foreground shadow-[var(--elev-xs),var(--edge)]'
				)}
			>
				<input
					type="radio"
					{name}
					value={option.value}
					checked={value === option.value}
					class="sr-only"
					onchange={() => (value = option.value)}
				/>
				{option.label}
			</label>
		{/each}
	</div>
</fieldset>
