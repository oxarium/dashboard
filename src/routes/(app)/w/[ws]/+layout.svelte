<script lang="ts">
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import PendingDeletion from '#lib/features/workspace/PendingDeletion.svelte';
	import { workspaceStatus } from '#lib/features/workspace/api.js';
	import type { LayoutProps } from './$types';

	let { children, params }: LayoutProps = $props();
	const shell = useShell();

	$effect(() => {
		try {
			// Only the slug, so "/" reopens the last workspace. Not sensitive.
			localStorage.setItem('last-workspace', params.ws);
		} catch {
			// Storage unavailable: not important.
		}
	});
</script>

<!-- Pages below may assume the workspace exists; it can disappear (deleted, membership removed). -->
{#if shell.workspace && workspaceStatus(shell.workspace) === 'pending_payment'}
	<!-- Made on a paid plan and not paid yet: only the payment exists (it loads only then). -->
	{#await import('#lib/features/platform/PayStep.svelte') then { default: PayStep }}
		<PayStep workspace={shell.workspace} />
	{/await}
{:else if shell.workspace}
	{#if workspaceStatus(shell.workspace) === 'pending_deletion'}
		<PendingDeletion workspace={shell.workspace} owner={shell.can('owner')} />
	{/if}
	{@render children()}
{/if}
