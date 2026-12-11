<script lang="ts">
	import CopyButton from './CopyButton.svelte';

	/** A one-time secret (token, accept link). Selectable, copyable, never re-fetched. */
	let { value, label }: { value: string; label: string } = $props();
</script>

<div class="flex items-stretch gap-2">
	<output
		aria-label={label}
		class="min-w-0 flex-1 rounded-lg border border-line-strong bg-gray-2 px-2.5 py-1.5 font-mono text-[13px] leading-5 break-all select-all"
	>
		{value}
	</output>
	<CopyButton {value} />
</div>
