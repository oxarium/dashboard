<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * A state in its colour, always with its word: moss is well, amber waits for someone, red is
	 * broken. Never for a label that is not a state.
	 */
	let { tone, children }: { tone: 'ok' | 'waiting' | 'broken'; children: Snippet } = $props();

	const TONE = {
		ok: 'bg-success-subtle text-success-text',
		waiting: 'bg-warning-subtle text-warning-text',
		broken: 'bg-danger-subtle text-danger-text'
	};
	const DOT = { ok: 'text-moss', waiting: 'text-amber', broken: 'text-red' };
</script>

<span
	class={[
		'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2 text-xs font-medium whitespace-nowrap',
		TONE[tone]
	]}
>
	<span class={['dot', DOT[tone]]} aria-hidden="true"></span>
	{@render children()}
</span>
