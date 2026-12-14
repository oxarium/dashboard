<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';

	/** Billing lives next to the workspace's users: with sign-in off there is nothing to show. */
	const shell = useShell();
</script>

<EmptyState title={m.billing_signin_off_title()} note={m.billing_signin_off_note()}>
	{#snippet action()}
		{#if shell.can('admin') && shell.workspace}
			<Button href={to.workspaceAuth(shell.workspace.slug)}>{m.billing_signin_open()}</Button>
		{/if}
	{/snippet}
</EmptyState>
