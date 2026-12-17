<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { installationsQuery } from '#lib/features/compute/deploys-api.js';
	import { safeInstallUrl } from '#lib/features/compute/install-url.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';

	// What the workspace is connected to outside Oxarium, one card per service. GitHub is the
	// first: the accounts whose repositories its projects may deploy from.
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const installations = createQuery(() => installationsQuery(ws.id));

	function connect() {
		if (!installations.data?.configured) return;
		const url = safeInstallUrl(installations.data.installUrl, location.origin);
		if (url) location.assign(url);
	}
</script>

<PageHeader title={m.nav_integrations()} />

<div class="grid max-w-2xl gap-4">
	<Card title="GitHub" flush>
		{#snippet actions()}
			{#if installations.data?.configured && shell.can('admin')}
				<Button size="sm" onclick={connect}>{m.integrations_github_connect()}</Button>
			{/if}
		{/snippet}
		{#if installations.isPending}
			<div class="p-5"><RowsSkeleton rows={2} columns={2} /></div>
		{:else if installations.isError}
			<div class="p-5">
				<QueryError error={installations.error} retry={() => installations.refetch()} />
			</div>
		{:else if !installations.data.configured}
			<p class="flex min-h-11 items-center px-5 py-2 text-sm text-gray-11">
				{m.error_github_not_configured()}
			</p>
		{:else if installations.data.data.length === 0}
			<p class="flex min-h-11 items-center px-5 py-2 text-sm text-gray-11">
				{m.integrations_github_none()}
			</p>
		{:else}
			<ul class="rows" data-testid="github-accounts">
				{#each installations.data.data as account (account.installation_id)}
					<li class="row flex-wrap gap-x-3 gap-y-1 py-3">
						<span class="grid min-w-0 flex-1 gap-0.5">
							<span class="truncate font-medium">{account.account_login}</span>
							<span class="text-[13px] text-gray-11">
								{account.repository_selection === 'all'
									? m.integrations_repos_all()
									: m.integrations_repos_selected()}
								· <RelativeTime iso={account.linked_at} />
							</span>
						</span>
						{#if account.suspended}
							<StatePill tone="waiting">{m.integrations_suspended()}</StatePill>
						{:else}
							<StatePill tone="ok">{m.integrations_connected()}</StatePill>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</Card>
</div>
