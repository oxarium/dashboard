<script lang="ts">
	import Choice from '#lib/features/ledger/Choice.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { Addon } from './api';

	/** Whether every new preview gets one like it, empty and with passwords of its own. */
	let { value = $bindable() }: { value: Addon['previews'] } = $props();
	const uid = $props.id();
</script>

<Choice
	name="{uid}-previews"
	legend={m.deploys_previews()}
	options={[
		{ value: 'own', label: m.addon_previews_own() },
		{ value: 'none', label: m.addon_previews_none() }
	]}
	bind:value
/>
