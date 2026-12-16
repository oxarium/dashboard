<script lang="ts">
	import { page } from '$app/state';
	import { sceneFor } from '#lib/features/shell/art.js';

	// A print of the area's scene, fading up into the paper under the page's last content.
	// Decorative: hidden from assistive technology, lazy, and its box is sized by CSS so it never
	// moves the page when it arrives.
	const scene = $derived(sceneFor(page.url.pathname));
</script>

<div class="page-art" aria-hidden="true">
	<img
		src="/art/{scene}-1600.webp"
		srcset="/art/{scene}-800.webp 800w, /art/{scene}-1600.webp 1600w"
		sizes="(min-width: 64rem) calc(100vw - 15rem), 100vw"
		alt=""
		width="1600"
		height="480"
		loading="lazy"
		decoding="async"
		draggable="false"
	/>
</div>
