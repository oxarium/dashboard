<script lang="ts">
	import { page } from '$app/state';
	import { sceneFor } from '#lib/features/shell/art.js';

	// A print of the area's scene, fading up into the paper under the page's last content.
	// Decorative: hidden from assistive technology, lazy, and its box is sized by CSS.
	const scene = $derived(sceneFor(page.url.pathname));

	// It sits under the page, so a page still filling in pushes it down. It shows only once the
	// page has stopped loading (no `aria-busy` in the main region for a moment), so it is never
	// seen to move; a new page hides it again until that page has settled.
	let box = $state<HTMLDivElement>();
	let settled = $state(false);
	$effect(() => {
		void page.url.pathname;
		const main = box?.closest('main');
		if (!main) return;
		settled = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		// Only a busy region restarts the wait; a page that keeps changing (a live log) still
		// settles, and so does one with a tab nobody has opened (its skeleton is hidden).
		const busy = () =>
			[...main.querySelectorAll('[aria-busy="true"]')].some(
				(region) => !region.closest('[hidden]')
			);
		const watch = () => {
			if (busy()) {
				clearTimeout(timer);
				timer = undefined;
			} else timer ??= setTimeout(() => (settled = true), 400);
		};
		const observer = new MutationObserver(watch);
		observer.observe(main, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ['aria-busy', 'hidden']
		});
		watch();
		return () => {
			observer.disconnect();
			clearTimeout(timer);
		};
	});
</script>

<div class="page-art" class:settled bind:this={box} aria-hidden="true">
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
