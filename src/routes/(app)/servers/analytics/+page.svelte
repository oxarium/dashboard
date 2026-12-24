<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import RegisterShardDialog from '#lib/features/analytics/v2/RegisterShardDialog.svelte';
	import ShardsView from '#lib/features/analytics/v2/ShardsView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { fullAnalytics } from '#lib/features/shell/nav.js';
	import { m } from '#lib/paraglide/messages.js';

	// Infrastructure → Analytics (insights.md "Shards"): the oxa-analytics shards, operators only.
	const full = $derived(fullAnalytics(useShell()));
	let registering = $state(false);
</script>

<PageHeader title={m.nav_analytics()}>
	{#snippet actions()}
		{#if full}
			<Button onclick={() => (registering = true)}>{m.av2_shard_register()}</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if full}
	<ShardsView />
	<RegisterShardDialog bind:open={registering} />
{:else}
	<EmptyState title={m.av2_off_server()} />
{/if}
