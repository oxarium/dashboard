<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import HourglassIcon from '@lucide/svelte/icons/hourglass';
	import EmptyState from './EmptyState.svelte';

	/**
	 * A screen built to the contract whose endpoints this server does not answer yet (404 or 501).
	 * Says so plainly instead of "not found", and shows no made-up data.
	 */
	let { name }: { name: string } = $props();
</script>

<EmptyState
	title={m.waiting_backend_title()}
	note={m.waiting_backend_note({ name })}
	icon={HourglassIcon}
/>
