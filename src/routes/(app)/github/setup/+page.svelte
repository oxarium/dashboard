<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toApiError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { deployKeys, linkInstallation } from '#lib/features/compute/deploys-api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import FolderGitIcon from '@lucide/svelte/icons/folder-git-2';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';

	// GitHub sends the person here after installing the app, with the installation and a one-time
	// state. The API knows which workspace the state was issued for; go there once it is linked.
	const shell = useShell();
	let failed = $state(false);
	// 422 from the API here is the state: unknown, used, too old or issued to someone else.
	let expired = $state(false);

	onMount(async () => {
		const installationId = Number(page.url.searchParams.get('installation_id'));
		const state = page.url.searchParams.get('state') ?? '';
		if (!Number.isInteger(installationId) || installationId <= 0 || !state) {
			failed = true;
			return;
		}
		try {
			const installation = await linkInstallation(installationId, state);
			const workspace = shell.workspaces.find((w) => w.id === installation.workspace_id);
			if (workspace) {
				await queryClient.invalidateQueries({ queryKey: deployKeys.installations(workspace.id) });
			}
			toast.success(m.deploys_installation_linked({ account: installation.account_login }));
			await goto(workspace ? to.workspace(workspace.slug) : to.home(), { replaceState: true });
		} catch (error) {
			expired = toApiError(error).status === 422;
			failed = true;
		}
	});
</script>

<svelte:head><title>GitHub</title></svelte:head>

<div class="mx-auto max-w-md py-16">
	{#if failed}
		<EmptyState
			title={expired ? m.deploys_installation_expired() : m.deploys_installation_failed()}
			icon={FolderGitIcon}
		>
			{#snippet action()}
				<Button href={to.home()}>{m.action_go_home()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<p class="text-center text-sm text-gray-11" role="status">{m.deploys_installation_linking()}</p>
	{/if}
</div>
