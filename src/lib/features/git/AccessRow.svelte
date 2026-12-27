<script lang="ts">
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { queryClient } from '#lib/api/query-client.js';
	import { deployKeys } from '#lib/features/compute/deploys-api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { forgetHostKey, type GitLink } from './api';

	/** What opens the repository, and the key by which a build knows its server again. */
	let { projectId, git, admin }: { projectId: string; git: GitLink; admin: boolean } = $props();

	const ACCESS = { none: m.git_access_public, key: m.git_access_key, token: m.git_access_token };
	let forgetting = $state(false);
</script>

<div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3.5">
	<span class="flex-1 text-sm">{m.git_access()}</span>
	<span class="text-[13px] text-gray-11">{ACCESS[git.auth]()}</span>
	{#if git.public_key}
		<CopyButton value={git.public_key} label={m.git_key_copy()} />
	{/if}
</div>
{#if git.host_key?.learned}
	<!-- Its fingerprint is there to be compared with what the server's owner sees over there. -->
	<div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3.5">
		<div class="grid min-w-0 flex-1 basis-56 gap-0.5">
			<span class="text-sm">{m.git_host_key()}</span>
			<code class="font-mono text-xs break-all text-gray-11">{git.host_key.fingerprint}</code>
		</div>
		{#if admin}
			<Button variant="outline" size="sm" onclick={() => (forgetting = true)}>
				{m.git_host_key_forget()}
			</Button>
		{/if}
	</div>
{/if}

<ConfirmDialog
	bind:open={forgetting}
	title={m.git_host_key_forget_title()}
	description={m.git_host_key_forget_body()}
	confirmLabel={m.git_host_key_forget()}
	onConfirm={async () => {
		await forgetHostKey(projectId);
		await queryClient.invalidateQueries({ queryKey: deployKeys.repository(projectId) });
	}}
/>
