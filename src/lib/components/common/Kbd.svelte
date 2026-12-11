<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<kbd
	class="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line-strong bg-gray-2 px-1 font-sans text-[11px] font-medium text-gray-11"
>
	{@render children()}
</kbd>
