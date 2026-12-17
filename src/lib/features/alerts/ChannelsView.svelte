<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import type { Project } from '#lib/api/types.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { withQuery } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import AddChannelDialog from './AddChannelDialog.svelte';
	import { channelsQuery } from './api';
	import ChannelInspector from './ChannelInspector.svelte';
	import { channelStatusView, channelTarget } from './labels';

	/** Where the workspace's alerts are sent. `adding` opens the dialog for a new place. */
	let {
		workspaceId,
		projects,
		adding = $bindable(false)
	}: { workspaceId: string; projects: Project[]; adding?: boolean } = $props();

	const channels = createQuery(() => channelsQuery(workspaceId));
	const list = $derived(channels.data?.data ?? []);
	const here = $derived(page.url.pathname as ResolvedPathname);
	const openId = $derived(page.url.searchParams.get('open'));
	const opened = $derived(
		openId === null ? undefined : list.find((channel) => channel.id === openId)
	);
	const open = (id: string) => goto(withQuery(here, { open: id }), { reset: false });
	const close = () => goto(here, { reset: false });
</script>

{#if channels.isPending}
	<RowsSkeleton rows={2} columns={3} />
{:else if channels.isError}
	<QueryError error={channels.error} retry={() => channels.refetch()} />
{:else}
	<Card
		title={m.alert_tab_channels()}
		count={list.length > 0 ? String(list.length) : undefined}
		flush
		class="max-w-4xl"
	>
		{#if list.length === 0}
			<div class="px-5 py-2">
				<EmptyState icon="bell" title={m.alert_channels_empty()}>
					{#snippet action()}
						<Button onclick={() => (adding = true)}>{m.alert_channel_add()}</Button>
					{/snippet}
				</EmptyState>
			</div>
		{:else}
			<ul class="rows text-sm" data-testid="alert-channels">
				{#each list as channel (channel.id)}
					<li class="row flex-wrap gap-x-6 gap-y-0.5 py-2">
						<a
							href={withQuery(here, { open: channel.id })}
							data-row
							data-sveltekit-reset="false"
							aria-current={channel.id === openId ? 'true' : undefined}
							class="min-w-0 truncate rounded-sm font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring sm:w-56"
						>
							{channel.name}
						</a>
						<span
							class="min-w-0 flex-1 truncate text-gray-11 max-sm:hidden"
							data-tooltip={channelTarget(channel)}
						>
							{channelTarget(channel)}
						</span>
						<StatusBadge view={channelStatusView(channel)} class="ml-auto" />
					</li>
				{/each}
			</ul>
		{/if}
	</Card>
{/if}

{#if opened}
	{#key opened.id}
		<ChannelInspector {workspaceId} channel={opened} {projects} onclose={close} />
	{/key}
{/if}

<AddChannelDialog
	bind:open={adding}
	{workspaceId}
	telegram={channels.data?.telegram_available ?? false}
	oncreated={(channel) => open(channel.id)}
/>
