<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The Oxarium mark: an ox, drawn as the ring of an "O" under a pair of horns. In ink, like
	 * everything that is not a state. `static/favicon.svg` is the same drawing.
	 */
	let { size = 20 }: { size?: number } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 32 32"
	role="img"
	aria-label={m.app_name()}
	class="shrink-0"
	fill="none"
	stroke="currentColor"
	stroke-width="3.4"
	stroke-linecap="round"
>
	<path d="M5 4.5c.5 6 4.6 9.4 11 9.4s10.5-3.4 11-9.4" />
	<circle cx="16" cy="21.2" r="7.3" />
</svg>
