<script lang="ts">
	import { page } from '$app/state';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import UserView from '#lib/features/enduser/UserView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';

	const shell = useShell();
	const project = $derived(shell.project!);
	const userId = $derived(page.params.user ?? '');
	// Set by the list's "Add user": the page says what happened.
	const added = $derived.by(() => {
		const value = page.url.searchParams.get('added');
		return value === 'invite' || value === 'direct' ? value : undefined;
	});
</script>

{#if !shell.has('auth')}
	<PillarUnavailable name={m.nav_auth()} />
{:else}
	{#key `${project.id}/${userId}`}
		<UserView projectId={project.id} {userId} {added} />
	{/key}
{/if}
