<script lang="ts">
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import AppPage from '#lib/features/apps/AppPage.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
	const shell = useShell();
</script>

{#if shell.has('apps')}
	<!-- Another app is another page: nothing typed for the last one stays. -->
	{#key params.app}<AppPage slug={params.app} />{/key}
{:else}
	<PillarUnavailable name={m.nav_apps()} />
{/if}
