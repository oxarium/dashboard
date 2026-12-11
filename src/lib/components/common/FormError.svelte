<script lang="ts">
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';

	/** Form-level error: one sentence, announced to screen readers. */
	let { message }: { message?: string | undefined } = $props();
</script>

<div aria-live="assertive" class="contents">
	{#if message}
		<p
			role="alert"
			class="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-subtle px-3 py-2 text-sm text-danger-text"
		>
			<CircleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
			<span>{message}</span>
		</p>
	{/if}
</div>
