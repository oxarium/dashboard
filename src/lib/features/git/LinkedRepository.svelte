<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { CreatedDeployment } from '#lib/features/compute/definitions-api.js';
	import type { RepositoryLink } from '#lib/features/compute/deploys-api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import DeployKey from './DeployKey.svelte';
	import { deployRepository } from './api';

	/** A repository that nothing was built from yet: its key when it needs one, and the first build. */
	let {
		projectId,
		environmentId,
		environmentName,
		branch,
		link,
		onstarted
	}: {
		projectId: string;
		environmentId: string;
		environmentName: string;
		/** The one that a preview follows. */
		branch?: string | null | undefined;
		link: RepositoryLink;
		onstarted: (deployment: CreatedDeployment) => void;
	} = $props();

	const shell = useShell();
	let starting = $state(false);
	async function deploy() {
		starting = true;
		try {
			onstarted(await deployRepository(projectId, environmentId, branch));
		} catch (error) {
			toastFailure(error);
		} finally {
			starting = false;
		}
	}
</script>

<Card title={link.repository}>
	{#snippet actions()}
		{#if shell.can('developer')}
			<Button size="sm" disabled={starting} onclick={deploy}>
				{starting ? m.compute_new_submitting() : m.compute_new_submit()}
			</Button>
		{/if}
	{/snippet}
	{#if link.git?.auth === 'key'}
		<DeployKey git={link.git} />
	{:else}
		<p class="text-sm text-gray-11">{m.compute_empty({ env: environmentName })}</p>
	{/if}
</Card>
