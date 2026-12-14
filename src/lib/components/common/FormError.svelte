<script lang="ts">
	/** Form-level error: one sentence, announced to screen readers. */
	let { message }: { message?: string | undefined } = $props();
</script>

<div aria-live="assertive" class="contents">
	{#if message}
		<p role="alert" class="notice notice-danger text-danger-text">
			{message}
		</p>
	{/if}
</div>
