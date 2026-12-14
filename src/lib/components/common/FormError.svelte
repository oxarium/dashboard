<script lang="ts">
	/**
	 * Form-level error: one sentence, announced to screen readers. Red unless it is about
	 * something that is not broken (`calm`: no connection, a wait the server named, a role).
	 */
	let { message, calm = false }: { message?: string | undefined; calm?: boolean } = $props();
</script>

<div aria-live="assertive" class="contents">
	{#if message}
		<p role="alert" class={['notice', !calm && 'notice-danger text-danger-text']}>
			{message}
		</p>
	{/if}
</div>
