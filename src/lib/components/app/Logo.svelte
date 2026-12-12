<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The Oxarium mark: an ox, drawn as the ring of an "O" under a pair of horns, on a verdigris
	 * tile (the patina of oxidised copper). `static/favicon.svg` is the same drawing.
	 */
	let { size = 24 }: { size?: number } = $props();
	const id = $props.id();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 32 32"
	role="img"
	aria-label={m.app_name()}
	class="shrink-0 drop-shadow-[0_1px_1px_rgb(0_0_0/0.18)]"
>
	<defs>
		<linearGradient id="{id}-tile" x1="0" y1="0" x2="1" y2="1">
			<stop offset="0" stop-color="#14968c" />
			<stop offset="1" stop-color="#075a57" />
		</linearGradient>
	</defs>
	<rect width="32" height="32" rx="8.5" fill="url(#{id}-tile)" />
	<path
		d="M1.2 8.5A7.3 7.3 0 0 1 8.5 1.2h15a7.3 7.3 0 0 1 7.3 7.3"
		fill="none"
		stroke="#fff"
		stroke-opacity=".28"
	/>
	<g fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round">
		<path d="M7.5 7.5c.4 4.6 3.7 7.3 8.5 7.3s8.1-2.7 8.5-7.3" />
		<circle cx="16" cy="20.3" r="5.2" />
	</g>
</svg>
