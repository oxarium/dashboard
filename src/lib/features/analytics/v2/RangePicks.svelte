<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { RANGES } from './api';
	import { RANGE_LABEL } from './labels';
	import { scope } from './scope.svelte.js';

	/** The period of the analytics sections; `segmented` sits in a card's corner. */
	let { segmented = false }: { segmented?: boolean } = $props();
</script>

<fieldset class="max-w-full min-w-0">
	<legend class="sr-only">{m.analytics_range()}</legend>
	<div class={['picks', segmented && 'segmented']}>
		{#each RANGES as option (option)}
			<label class="pick">
				<input
					type="radio"
					name="analytics-v2-range"
					value={option}
					checked={scope.range === option}
					class="sr-only"
					onchange={() => (scope.range = option)}
				/>
				{RANGE_LABEL[option]()}
			</label>
		{/each}
	</div>
</fieldset>
