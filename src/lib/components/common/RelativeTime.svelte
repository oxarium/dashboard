<script lang="ts">
	import { dateTime, relativeTime } from '#lib/i18n/format.js';
	import { now } from './now.svelte.js';

	/**
	 * "5 minutes ago", with the exact date and time as a tooltip (see TooltipLayer). `short` is
	 * the form for a column of times ("5 min ago"). A time never breaks over two lines.
	 */
	let {
		iso,
		short = false,
		class: className = ''
	}: { iso: string; short?: boolean; class?: string } = $props();

	const absolute = $derived(dateTime(iso));
	const relative = $derived(relativeTime(iso, now.current, undefined, short ? 'narrow' : 'long'));
</script>

<time datetime={iso} data-tooltip={absolute} class="whitespace-nowrap tabular-nums {className}">
	{relative}
</time>
