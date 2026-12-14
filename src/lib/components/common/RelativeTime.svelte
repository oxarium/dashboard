<script lang="ts">
	import { dateTime, relativeTime } from '#lib/i18n/format.js';
	import { now } from './now.svelte.js';

	/**
	 * "5 min ago", with the exact date and time as a tooltip (see TooltipLayer). One short form
	 * everywhere, and a time never breaks over two lines.
	 */
	let { iso, class: className = '' }: { iso: string; class?: string } = $props();

	const absolute = $derived(dateTime(iso));
	const relative = $derived(relativeTime(iso, now.current, undefined, 'narrow'));
</script>

<time datetime={iso} data-tooltip={absolute} class="whitespace-nowrap tabular-nums {className}">
	{relative}
</time>
