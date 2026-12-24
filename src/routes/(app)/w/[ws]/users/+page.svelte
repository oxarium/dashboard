<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import PeopleView from '#lib/features/enduser/PeopleView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
</script>

<svelte:head><title>{m.nav_people()} · {ws.name}</title></svelte:head>

{#if !shell.has('people')}
	<PillarUnavailable name={m.nav_people()} />
{:else}
	<PageHeader title={m.nav_people()} />
	{#key ws.id}
		<PeopleView workspaceId={ws.id} ws={ws.slug} />
	{/key}
{/if}
