<script lang="ts">
	import { ApiError } from '#lib/api/errors.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import SignInFirst from './SignInFirst.svelte';

	/**
	 * A billing read that failed. Two answers are not errors but a step not taken yet: sign-in is
	 * off for the workspace (billing lives next to its users), or its database is still being
	 * prepared. Those get a calm next step instead of a red box.
	 */
	let { error, retry }: { error: unknown; retry: () => unknown } = $props();

	const problem = $derived(error instanceof ApiError ? error.problem : undefined);
</script>

{#if problem === 'auth_disabled' || problem === 'auth_not_ready'}
	<SignInFirst />
{:else if problem === 'billing_not_ready'}
	<EmptyState title={m.billing_preparing_title()} note={m.billing_preparing_note()}>
		{#snippet action()}
			<Button variant="outline" onclick={() => retry()}>{m.action_retry()}</Button>
		{/snippet}
	</EmptyState>
{:else}
	<QueryError {error} {retry} />
{/if}
