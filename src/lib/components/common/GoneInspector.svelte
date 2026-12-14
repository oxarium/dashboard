<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Inspector from './Inspector.svelte';

	/**
	 * The address opens something its list no longer has (deleted, or decided by someone else
	 * while it was open). Said where the thing would be, with Close as the way back to the list.
	 */
	let { onclose }: { onclose: () => void } = $props();
</script>

<Inspector title={m.inspector_label()} {onclose}>
	<p role="status" class="notice" data-way="back">{m.error_not_found()}</p>
</Inspector>
