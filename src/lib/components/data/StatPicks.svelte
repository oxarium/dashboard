<script lang="ts" module>
	import type { Stat } from './StatRow.svelte';

	export type StatPick<T extends string> = Pick<Stat, 'label' | 'value'> & { id: T };
</script>

<script lang="ts" generics="T extends string">
	/**
	 * A StatRow whose figures say what the chart under them draws: each cell is one choice, and the
	 * chosen one carries a current tab's line. Four cells: two a row on a phone.
	 */
	let {
		stats,
		legend,
		chosen = $bindable(),
		testid
	}: {
		stats: StatPick<T>[];
		/** What is chosen here, for a screen reader. */
		legend: string;
		chosen: T;
		testid?: string;
	} = $props();

	const name = $props.id();
</script>

<fieldset data-testid={testid}>
	<legend class="sr-only">{legend}</legend>
	<!-- The hairlines are the line colour showing through a 1 px gap between cells. -->
	<div class="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
		{#each stats as stat (stat.id)}
			<label
				class="relative grid min-w-0 cursor-pointer content-start gap-1 bg-sheet px-5 py-4 hover:bg-gray-2 has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset"
			>
				<input
					type="radio"
					{name}
					value={stat.id}
					checked={chosen === stat.id}
					class="sr-only"
					onchange={() => (chosen = stat.id)}
				/>
				<span class={['text-[13px]', chosen === stat.id ? 'font-medium' : 'text-gray-11']}>
					{stat.label}
				</span>
				<span class="font-display text-[1.75rem] leading-tight tabular-nums sm:text-stat">
					{stat.value}
				</span>
				{#if chosen === stat.id}
					<!-- A border, so that it stays when forced colours drop the backgrounds. -->
					<span class="absolute inset-x-0 bottom-0 border-b-2 border-(--brand)" aria-hidden="true"
					></span>
				{/if}
			</label>
		{/each}
	</div>
</fieldset>
