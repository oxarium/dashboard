<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import WorkspaceSignIn from '#lib/features/enduser/WorkspaceSignIn.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import Icon from '@lucide/svelte/icons/fingerprint-pattern';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
</script>

<svelte:head><title>{m.nav_signin()} · {ws.name}</title></svelte:head>

{#if !shell.has('auth')}
	<PillarUnavailable name={m.nav_signin()} icon={Icon} />
{:else}
	<PageHeader title={m.nav_signin()} />
	{#key ws.id}
		<WorkspaceSignIn workspaceId={ws.id} />
	{/key}
{/if}
