<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import EmptyState from './EmptyState.svelte';

	/**
	 * A part of a screen built to the contract whose endpoints this server does not answer yet
	 * (404 or 501). One line, the same a whole area gets (`PillarUnavailable`), and no made-up
	 * data.
	 */
	let { name }: { name: string } = $props();
</script>

<EmptyState title={m.pillar_unavailable({ name })} />
