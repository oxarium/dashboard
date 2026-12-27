<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { servicesQuery } from './api';
	import { deleteDisk, disksQuery, type Disk } from './disks';

	/**
	 * What the services of an environment keep from one deployment to the next, under the services
	 * themselves. Nothing while there is none: a disk is made in the settings of its service.
	 */
	let { environmentId, production }: { environmentId: string; production: boolean } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const services = createQuery(() => servicesQuery(environmentId));
	const running = $derived(services.data?.map((one) => one.deployment_id).join());
	const disks = createQuery(() => disksQuery(environmentId, running));

	let dropping = $state<Disk | null>(null);
	let dropOpen = $state(false);
	async function drop(typed: string) {
		if (!dropping) return;
		await deleteDisk(environmentId, dropping.id, typed);
		toast.success(m.apps_disk_deleted());
		await disks.refetch();
	}
</script>

{#if disks.isError}
	<Card title={m.apps_disks()}>
		<QueryError error={disks.error} retry={() => disks.refetch()} />
	</Card>
{:else if disks.data && disks.data.length > 0}
	<Card title={m.apps_disks()} count={formatNumber(disks.data.length)} flush>
		{#snippet actions()}
			<!-- Those of a preview are in no backup. -->
			{#if production && shell.workspace && shell.project}
				<Button
					size="sm"
					variant="outline"
					href={to.projectBackups(shell.workspace.slug, shell.project.id)}
				>
					{m.nav_backups()}
				</Button>
			{/if}
		{/snippet}
		<ul class="rows" aria-label={m.apps_disks()} data-testid="disks">
			{#each disks.data as disk (disk.id)}
				<li class="row min-h-12 flex-wrap gap-x-3 gap-y-1 py-2 text-[13px]">
					<div class="min-w-0 flex-1 basis-40">
						<p class="truncate font-mono text-sm font-medium">{disk.name}</p>
						{#if disk.path}
							<p class="truncate font-mono text-xs text-gray-11">{disk.path}</p>
						{/if}
					</div>
					{#if disk.lost_at}
						<span class="text-danger-text">{m.disk_lost()}</span>
					{:else}
						{#if !disk.in_use}
							<span class="text-warning-text">{m.apps_disk_unused()}</span>
						{/if}
						{#if disk.bytes_used !== null}
							<span class="text-gray-11 tabular-nums">{bytes(disk.bytes_used)}</span>
						{/if}
					{/if}
					{#if !disk.in_use && admin}
						<Button
							size="sm"
							variant="ghost"
							aria-label="{m.action_delete()}: {disk.name}"
							onclick={() => {
								dropping = disk;
								dropOpen = true;
							}}
						>
							{m.action_delete()}
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
	</Card>
{/if}

<TypeToConfirm
	bind:open={dropOpen}
	title={m.apps_disk_delete_title({ name: dropping?.name ?? '' })}
	description={m.apps_disk_delete_text()}
	name={dropping?.name ?? ''}
	confirmLabel={m.action_delete()}
	onConfirm={drop}
/>
