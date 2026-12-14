<script lang="ts" generics="T extends string">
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
	<div class="picks">
		{#each options as option (option.value)}
			<label class="pick">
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
