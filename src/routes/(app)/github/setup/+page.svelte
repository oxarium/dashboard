<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { queryClient } from '#lib/api/query-client.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { deployKeys, linkInstallation } from '#lib/features/compute/deploys-api.js';
	import { takeGithubReturn } from '#lib/features/compute/github-return.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import FolderGitIcon from '@lucide/svelte/icons/folder-git-2';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';

	// GitHub sends the person here after installing the app, with the installation and the
	// one-time state. Link it to the workspace that started it, then go back to where they were.
	let failed = $state(false);

	onMount(async () => {
		const installationId = Number(page.url.searchParams.get('installation_id'));
		const state = page.url.searchParams.get('state') ?? '';
		const back = takeGithubReturn();
		if (!back || !Number.isInteger(installationId) || installationId <= 0 || !state) {
			failed = true;
			return;
		}
		try {
			const installation = await linkInstallation(back.workspaceId, installationId, state);
			await queryClient.invalidateQueries({ queryKey: deployKeys.installations(back.workspaceId) });
			toast.success(m.deploys_installation_linked({ account: installation.account_login }));
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- a path of this app, checked when read back
			await goto(`${back.path}?repository=1`, { replaceState: true });
		} catch {
			failed = true;
		}
	});
</script>

<svelte:head><title>GitHub</title></svelte:head>

<div class="mx-auto max-w-md py-16">
	{#if failed}
		<EmptyState title={m.deploys_installation_failed()} icon={FolderGitIcon}>
			{#snippet action()}
				<Button href={to.home()}>{m.action_go_home()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<p class="text-center text-sm text-gray-11" role="status">{m.deploys_installation_linking()}</p>
	{/if}
</div>
