<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { instanceKeys } from './backups';
	import { releaseNews, upgradeCommand, upgradeTo, type InstanceRelease } from './release';

	/**
	 * The release that runs, and the newest one when there is a newer: what is new in it, and the
	 * upgrade. The server does it itself and the console stays reachable, so the page waits where it
	 * is; its own files are the old release's, so it loads itself again once the new one runs. A
	 * server that cannot do it shows the line to run there.
	 */
	let { release }: { release: InstanceRelease } = $props();

	const news = $derived(releaseNews(release));
	let busy = $state(false);

	let shown: string | undefined;
	$effect(() => {
		shown ??= release.version;
		if (release.version !== shown) location.reload();
	});

	async function upgrade(version: string) {
		busy = true;
		try {
			queryClient.setQueryData(instanceKeys.release, await upgradeTo(version));
		} catch (error) {
			toastFailure(error);
			// Somebody else began it, or there is a newer one by now.
			await queryClient.invalidateQueries({ queryKey: instanceKeys.release });
		} finally {
			busy = false;
		}
	}
</script>

<Card title={m.release_title()} flush class="min-w-0">
	<ul class="rows" data-testid="release">
		<li class="row gap-3">
			<span class="flex-1 font-medium tabular-nums">{release.version}</span>
			{#if !news && release.checked_at}
				<span class="text-[13px] text-gray-11">{m.release_newest()}</span>
			{/if}
		</li>
		{#if news}
			<li class="row flex-wrap gap-x-3 gap-y-2 py-2.5" data-testid="release-news">
				<div class="grid min-w-0 flex-1 basis-60 gap-1" role="status">
					<span
						class={cn(
							'flex items-center gap-2 font-medium',
							news.kind === 'failed' && 'text-danger-text'
						)}
					>
						{#if news.kind !== 'newer'}
							<span
								class={cn('dot', news.kind === 'failed' ? 'text-red' : 'text-amber')}
								aria-hidden="true"
							></span>
						{/if}
						{#if news.kind === 'running'}
							{m.release_running({ version: news.version })}
						{:else if news.kind === 'failed'}
							{m.release_failed({ version: news.version })}
						{:else}
							{m.release_newer({ version: news.version })}
						{/if}
					</span>
					{#if news.error}
						<code class="pl-3.5 font-mono text-[13px] [overflow-wrap:anywhere] text-gray-11">
							{news.error}
						</code>
					{/if}
				</div>
				{#if release.newest && news.kind !== 'running'}
					<Button
						size="sm"
						variant="ghost"
						class="max-sm:-ml-2.5"
						href={release.newest.notes_url}
						target="_blank"
						rel="noreferrer"
					>
						{m.release_notes()}
					</Button>
					{#if release.can_upgrade}
						<Button size="sm" disabled={busy} onclick={() => upgrade(news.version)}>
							{busy
								? m.state_working()
								: news.kind === 'failed'
									? m.action_retry()
									: m.release_upgrade()}
						</Button>
					{/if}
				{/if}
			</li>
			{#if release.newest && news.kind !== 'running' && !release.can_upgrade}
				{@const command = upgradeCommand(release.newest.version)}
				<li class="px-5 py-4" data-testid="release-command">
					<div
						class="flex items-center gap-2 rounded-md border border-line bg-gray-2 py-1 pr-1 pl-3"
					>
						<code class="min-w-0 flex-1 font-mono text-[13px] [overflow-wrap:anywhere]">
							{command}
						</code>
						<CopyButton value={command} variant="ghost" size="icon-sm" />
					</div>
				</li>
			{/if}
		{/if}
	</ul>
</Card>
