<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import {
		exportsQuery,
		requestExport,
		type WorkspaceExport
	} from '#lib/features/workspace/api.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	/** leaving.md "Data export": the owner asks, the job prepares, the links last 7 days. */
	let { workspaceId }: { workspaceId: string } = $props();

	const exports = createQuery(() => exportsQuery(workspaceId));
	const preparing = $derived(exports.data?.some((e) => e.status === 'preparing') ?? false);
	let pending = $state(false);

	const STATUS: Record<WorkspaceExport['status'], () => string> = {
		preparing: m.workspace_export_preparing,
		ready: m.workspace_export_ready,
		failed: m.workspace_export_failed,
		expired: m.workspace_export_expired
	};

	async function request() {
		pending = true;
		try {
			const created = await requestExport(workspaceId);
			queryClient.setQueryData<WorkspaceExport[]>(keys.workspaceExports(workspaceId), (list) => [
				created,
				...(list ?? [])
			]);
			toast.success(m.workspace_export_requested());
		} catch (error) {
			toast.error(describeError(error));
		} finally {
			pending = false;
		}
	}
</script>

<Card title={m.workspace_export_title()}>
	<!-- One row: what it does, and the button; the exports asked for come under it. -->
	<div class="flex flex-wrap items-center gap-x-4 gap-y-3">
		<p class="min-w-0 flex-1 basis-48 text-sm text-gray-11">{m.workspace_export_what()}</p>
		<Button size="sm" variant="outline" disabled={pending || preparing} onclick={request}>
			{m.workspace_export_action()}
		</Button>
	</div>
	{#if exports.isError}
		<div class="mt-4"><QueryError error={exports.error} retry={() => exports.refetch()} /></div>
	{:else if exports.data?.length}
		<ul
			class="mt-4 grid gap-3 border-t border-line pt-4 text-sm"
			aria-label={m.workspace_export_list()}
		>
			{#each exports.data as item (item.id)}
				<li class="grid gap-1" data-testid="workspace-export">
					<div class="flex flex-wrap items-baseline gap-x-3">
						<span class="font-medium">{STATUS[item.status]()}</span>
						<span class="text-gray-11">
							{m.workspace_export_requested_at({ date: shortDate(item.requested_at) })}
						</span>
						{#if item.status === 'ready' && item.expires_at}
							<span class="text-gray-11">
								{m.workspace_export_links_until({ date: shortDate(item.expires_at) })}
							</span>
						{/if}
					</div>
					{#if item.error}
						<p class="text-danger-text">{item.error}</p>
					{/if}
					{#if item.status === 'ready'}
						<ul class="grid gap-0.5">
							{#each item.files as file (file.name)}
								<li class="flex flex-wrap gap-x-2">
									{#if file.url}
										<a
											class="font-mono text-[12.5px] text-accent-text hover:underline"
											href={file.url}
											download
										>
											{file.name}
										</a>
									{:else}
										<span class="font-mono text-[12.5px]">{file.name}</span>
									{/if}
									{#if file.size_bytes !== null}
										<span class="text-gray-11 tabular-nums">{bytes(file.size_bytes)}</span>
									{/if}
									{#if file.error}
										<span class="text-danger-text">{file.error}</span>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</Card>
