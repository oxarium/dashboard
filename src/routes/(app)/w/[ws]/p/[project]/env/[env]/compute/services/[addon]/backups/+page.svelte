<script lang="ts">
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import AddonView from '#lib/features/addons/AddonView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();
	const shell = useShell();
	const env = $derived(shell.environments.find((one) => one.id === data.environmentId));
</script>

{#if !shell.has('addons')}
	<PillarUnavailable name={m.addons_title()} />
{:else if env}
	<AddonView
		environmentId={env.id}
		environmentName={env.name}
		production={env.kind === 'production'}
		name={params.addon}
		part="backups"
	/>
{/if}
