<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import Card from '#lib/components/common/Card.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { withQuery } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { channelsQuery } from './api';
	import { channelStatusView, channelTarget } from './labels';

	/** Beside the rules: where what they find is sent. A row opens the channel on its own tab. */
	let { workspaceId, channels: tab }: { workspaceId: string; channels: ResolvedPathname } =
		$props();

	const channels = createQuery(() => channelsQuery(workspaceId));
	const list = $derived(channels.data?.data ?? []);
</script>

<Card title={m.alert_tab_channels()} flush>
	{#if channels.isPending}
		<div class="px-5 py-2"><RowsSkeleton rows={2} columns={2} /></div>
	{:else if channels.isError}
		<div class="p-5">
			<QueryError error={channels.error} retry={() => channels.refetch()} />
		</div>
	{:else if list.length === 0}
		<div class="grid justify-items-start gap-3 px-5 py-4 text-sm">
			<p>{m.alert_channels_empty()}</p>
			<Button size="sm" href={tab}>{m.alert_channel_add()}</Button>
		</div>
	{:else}
		<ul class="rows text-sm" data-testid="alert-sent-to">
			{#each list as channel (channel.id)}
				<li class="row gap-x-4 py-2">
					<div class="min-w-0 flex-1">
						<a
							href={withQuery(tab, { open: channel.id })}
							data-row
							class="block truncate rounded-sm font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring"
						>
							{channel.name}
						</a>
						<span class="block truncate text-[13px] text-gray-11">{channelTarget(channel)}</span>
					</div>
					<StatusBadge view={channelStatusView(channel)} />
				</li>
			{/each}
		</ul>
	{/if}
</Card>
