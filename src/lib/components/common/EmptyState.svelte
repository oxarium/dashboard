<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, action }: { title: string; action?: Snippet } = $props();
</script>

<div
	class="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center"
>
	<p class="text-muted-foreground">{title}</p>
	{@render action?.()}
</div>
