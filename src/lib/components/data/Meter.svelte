<script lang="ts">
	/**
	 * How much of an allowance is used: the name at left, "used / limit" at right, a thin bar, and
	 * one muted line under it (the period, when it starts over). Without a limit: the use alone.
	 */
	let {
		label,
		used,
		limit,
		share,
		note,
		over = false,
		testid
	}: {
		label: string;
		used: string;
		limit?: string;
		/** Used of the limit, 0–100. */
		share?: number;
		note?: string;
		/** Past the limit: the bar turns amber and says so. */
		over?: boolean;
		testid?: string;
	} = $props();
</script>

<div class="grid min-w-0 content-start gap-2" data-testid={testid}>
	<p class="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
		<span>{label}</span>
		<span class="tabular-nums">
			{used}
			{#if limit}<span class="text-gray-11">/ {limit}</span>{/if}
		</span>
	</p>
	{#if share !== undefined}
		<span class="h-1 overflow-hidden rounded-full bg-gray-4" aria-hidden="true">
			<span
				class={['block h-full rounded-full', over ? 'bg-amber' : 'bg-accent-9']}
				style:width="{Math.max(share > 0 ? 1 : 0, Math.min(100, share))}%"
			></span>
		</span>
	{/if}
	{#if note}
		<p class="text-[13px] text-gray-11">{note}</p>
	{/if}
</div>
