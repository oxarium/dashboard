<script lang="ts">
	let { id, message }: { id: string; message?: string | undefined } = $props();
</script>

{#if message}
	<p {id} class="text-sm text-danger-text">{message}</p>
{/if}
