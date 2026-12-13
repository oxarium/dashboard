<script lang="ts">
	import { ApiError } from '#lib/api/errors.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import HourglassIcon from '@lucide/svelte/icons/hourglass';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';

	/**
	 * A billing read that failed. Two answers are not errors but a step not taken yet: sign-in is
	 * off for the workspace (billing lives next to its users), or its database is still being
	 * prepared. Those get a calm next step instead of a red box.
	 */
	let { error, retry }: { error: unknown; retry: () => unknown } = $props();

	const shell = useShell();
	const problem = $derived(error instanceof ApiError ? error.problem : undefined);
</script>

{#if problem === 'auth_disabled' || problem === 'auth_not_ready'}
	<EmptyState
		title={m.billing_signin_off_title()}
		note={m.billing_signin_off_note()}
		icon={KeyRoundIcon}
	>
		{#snippet action()}
			{#if shell.can('admin') && shell.workspace}
				<Button href={to.workspaceAuth(shell.workspace.slug)}>{m.billing_signin_open()}</Button>
			{/if}
		{/snippet}
	</EmptyState>
{:else if problem === 'billing_not_ready'}
	<EmptyState
		title={m.billing_preparing_title()}
		note={m.billing_preparing_note()}
		icon={HourglassIcon}
	>
		{#snippet action()}
			<Button variant="outline" onclick={() => retry()}>{m.action_retry()}</Button>
		{/snippet}
	</EmptyState>
{:else}
	<QueryError {error} {retry} />
{/if}
