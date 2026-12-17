<script lang="ts">
	import { now } from '#lib/components/common/now.svelte.js';
	import { dateTime, relativeTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Below an answer: how fresh it is, and whether it was sampled. In a card it is the card's
	 * last row (`footer`).
	 */
	let {
		estimated,
		until,
		footer = false
	}: { estimated: boolean; until: string | null; footer?: boolean } = $props();
</script>

{#if until || estimated}
	<p
		class={[
			'flex flex-wrap gap-x-4 text-[13px] text-gray-11',
			footer && 'min-h-11 items-center border-t border-line px-5 py-2.5'
		]}
		data-testid="analytics-data-note"
	>
		{#if until}
			<span data-tooltip={dateTime(until)}>
				{m.av2_data_until({ time: relativeTime(until, now.current) })}
			</span>
		{/if}
		{#if estimated}
			<span>{m.analytics_estimated()}</span>
		{/if}
	</p>
{/if}
