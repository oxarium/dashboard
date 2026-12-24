<script lang="ts">
	import { page } from '$app/state';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import UserView from '#lib/features/enduser/UserView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';

	const shell = useShell();
	const project = $derived(shell.project!);
	const userId = $derived(page.params.user ?? '');
</script>

{#if !shell.has('auth') || !shell.has('auth_accounts')}
	<PillarUnavailable name={m.nav_auth()} />
{:else}
	{#key `${project.id}/${userId}`}
		<UserView projectId={project.id} {userId} />
	{/key}
{/if}
