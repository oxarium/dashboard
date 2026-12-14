<script lang="ts">
	/**
	 * One tooltip for the whole app. Any element with `data-tooltip="text"` shows it on hover
	 * (after a short delay) or keyboard focus. No per-instance components, no positioning library,
	 * and it is never clipped by scrolling containers (fixed position at the root).
	 * `data-tooltip-side="right"` puts it beside the element (the rail's icons).
	 */
	let text = $state('');
	let visible = $state(false);
	let top = $state(0);
	let left = $state(0);
	let below = $state(false);
	let el = $state<HTMLDivElement | null>(null);
	let target: HTMLElement | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const GAP = 6;

	function find(node: EventTarget | null): HTMLElement | null {
		return node instanceof Element ? node.closest<HTMLElement>('[data-tooltip]') : null;
	}

	async function show(next: HTMLElement) {
		target = next;
		text = next.dataset.tooltip ?? '';
		if (!text) return;
		visible = true;
		await Promise.resolve();
		place();
	}

	function place() {
		if (!target || !el) return;
		const anchor = target.getBoundingClientRect();
		const tip = el.getBoundingClientRect();
		if (target.dataset.tooltipSide === 'right') {
			below = false;
			top = anchor.top + anchor.height / 2 - tip.height / 2;
			left = anchor.right + GAP;
			return;
		}
		below = anchor.top - tip.height - GAP < 4;
		top = below ? anchor.bottom + GAP : anchor.top - tip.height - GAP;
		const centered = anchor.left + anchor.width / 2 - tip.width / 2;
		left = Math.min(Math.max(4, centered), window.innerWidth - tip.width - 4);
	}

	function hide() {
		clearTimeout(timer);
		visible = false;
		target = null;
	}

	function onpointerover(event: PointerEvent) {
		const next = find(event.target);
		if (next === target) return;
		clearTimeout(timer);
		if (!next) return hide();
		timer = setTimeout(() => void show(next), visible ? 0 : 400);
	}

	function onfocusin(event: FocusEvent) {
		const next = find(event.target);
		if (next && (event.target as HTMLElement).matches(':focus-visible')) void show(next);
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && visible) hide();
	}
</script>

<svelte:document {onpointerover} {onfocusin} onfocusout={hide} onpointerdown={hide} {onkeydown} />
<svelte:window onscroll={hide} onresize={hide} />

{#if visible}
	<div
		bind:this={el}
		role="tooltip"
		class="pointer-events-none fixed z-[60] max-w-xs animate-in rounded-md bg-gray-12 px-2 py-1 text-xs text-gray-1 fade-in-0 {below
			? 'slide-in-from-top-1'
			: 'slide-in-from-bottom-1'}"
		style:top="{top}px"
		style:left="{left}px"
	>
		{text}
	</div>
{/if}
