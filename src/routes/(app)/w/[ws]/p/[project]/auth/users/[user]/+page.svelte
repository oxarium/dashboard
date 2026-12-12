<script lang="ts">
	import { page } from '$app/state';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import UserView from '#lib/features/enduser/UserView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import Icon from '@lucide/svelte/icons/fingerprint-pattern';

	const shell = useShell();
	const project = $derived(shell.project!);
	const userId = $derived(page.params.user ?? '');
</script>

{#if !shell.has('auth')}
	<PillarUnavailable name={m.nav_auth()} icon={Icon} />
{:else}
	{#key `${project.id}/${userId}`}
		<UserView projectId={project.id} {userId} />
	{/key}
{/if}
