<script lang="ts">
	import { page } from '$app/state';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import PersonView from '#lib/features/enduser/PersonView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const personId = $derived(page.params.person ?? '');
</script>

{#if !shell.has('people')}
	<PillarUnavailable name={m.nav_people()} />
{:else}
	{#key `${ws.id}/${personId}`}
		<PersonView workspaceId={ws.id} {personId} />
	{/key}
{/if}
