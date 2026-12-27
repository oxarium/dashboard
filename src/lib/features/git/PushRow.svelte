<script lang="ts">
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { patient } from '#lib/patient.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { GitLink } from './api';

	/**
	 * Whether pushes deploy: until a first message came from the repository's host this sets its
	 * webhook up, afterwards it says when the last one came and what became of it.
	 */
	let {
		projectId,
		git,
		admin,
		class: className = ''
	}: { projectId: string; git: GitLink; admin: boolean; class?: string } = $props();

	const { last_at: lastAt, last_result: result } = $derived(git.webhook);
	let open = $state(false);
	let wanted = $state(false);
	let confirming = $state(false);
	const loadDialog = patient(() => import('./WebhookDialog.svelte'), true);
	function show() {
		wanted = true;
		open = true;
	}
</script>

<div class={['flex flex-wrap items-center gap-x-4 gap-y-2', className]} data-testid="git-push">
	<span class="flex-1 text-sm">{m.git_push()}</span>
	{#if lastAt}
		<span class="text-[13px] text-gray-11">
			{result === 'ignored' ? m.git_push_ignored() : m.git_push_deployed()}
			<RelativeTime iso={lastAt} />
		</span>
	{/if}
	{#if admin}
		<Button
			variant="outline"
			size="sm"
			onpointerenter={loadDialog}
			onclick={() => (lastAt ? (confirming = true) : show())}
		>
			{lastAt ? m.git_push_new_secret() : m.git_push_setup()}
		</Button>
	{:else if !lastAt}
		<span class="text-[13px] text-gray-11">{m.git_push_off()}</span>
	{/if}
</div>

{#if wanted}
	{#await loadDialog() then { default: WebhookDialog }}
		<WebhookDialog bind:open {projectId} {git} />
	{/await}
{/if}
<ConfirmDialog
	bind:open={confirming}
	tone="default"
	title={m.git_push_new_secret_title()}
	description={m.git_push_new_secret_body()}
	confirmLabel={m.git_push_new_secret()}
	onConfirm={async () => show()}
/>
