<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { CURRENCIES, type Currency } from './api.js';

	/**
	 * What a workspace pays in: one of two, both in view (a choice, not a menu). The chosen one
	 * wears the blue of what is selected.
	 */
	let { value = $bindable(), name = 'currency' }: { value: Currency; name?: string } = $props();

	const LABEL: Record<Currency, () => string> = {
		IDR: m.currency_idr,
		USD: m.currency_usd
	};
</script>

<div
	role="radiogroup"
	aria-label={m.currency_label()}
	class="inline-flex rounded-md border border-input bg-sheet p-0.5"
>
	{#each CURRENCIES as currency (currency)}
		<label
			class="cursor-pointer rounded-[5px] px-2.5 py-1 text-[13px] font-medium text-gray-11 has-checked:bg-accent-subtle has-checked:text-accent-text has-focus-visible:ring-2 has-focus-visible:ring-ring"
			data-currency={currency}
		>
			<input type="radio" {name} value={currency} bind:group={value} class="sr-only" />
			{LABEL[currency]()}
		</label>
	{/each}
</div>
