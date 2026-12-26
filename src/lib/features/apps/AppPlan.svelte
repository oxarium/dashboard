<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { AppCheck } from './api';
	import { databaseText } from './words';

	/**
	 * What pressing Install makes, as facts: the services with their images, whose Postgres it is,
	 * the disks, and what it takes from the server. Memory that is not there is said in ochre,
	 * right here; it does not forbid the install.
	 */
	let { check, pending = false }: { check: AppCheck | undefined; pending?: boolean } = $props();

	const MIB = 1024 * 1024;
	const short = $derived(
		check?.memory_mb != null &&
			check.memory_free_mb != null &&
			check.memory_mb > check.memory_free_mb
	);
	const TERM = 'text-[13px] leading-5 text-gray-11';
</script>

{#if check}
	<dl
		class="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm"
		data-testid="app-plan"
		aria-busy={pending}
	>
		<dt class={TERM}>{m.compute_tab_services()}</dt>
		<dd class="grid gap-1.5">
			{#each check.services as service (service.compose_name)}
				<div class="min-w-0">
					<p class="truncate font-medium">{service.compose_name}</p>
					<p class="truncate font-mono text-[13px] text-gray-11">{service.image}</p>
				</div>
			{/each}
		</dd>
		{#each check.databases as database (database.service)}
			<dt class={TERM}>{m.apps_database()}</dt>
			<dd>{databaseText(database)}</dd>
		{/each}
		{#if check.volumes.length > 0}
			<dt class={TERM}>{m.apps_disks()}</dt>
			<dd class="wrap-anywhere">{check.volumes.map((volume) => volume.name).join(', ')}</dd>
		{/if}
		{#if check.memory_mb != null}
			<dt class={TERM}>{m.compute_memory()}</dt>
			<dd class={['tabular-nums', short && 'text-warning-text']} data-testid="app-memory">
				{bytes(check.memory_mb * MIB)}
				{#if check.memory_free_mb != null}
					{@const free = bytes(Math.max(0, check.memory_free_mb) * MIB)}
					<span class={short ? '' : 'text-gray-11'}>
						({short ? m.apps_memory_short({ free }) : m.apps_memory_free({ free })})
					</span>
				{/if}
			</dd>
		{/if}
		{#if check.download_bytes != null}
			<dt class={TERM}>{m.apps_download()}</dt>
			<dd class="tabular-nums">{bytes(check.download_bytes)}</dd>
		{/if}
	</dl>
{:else}
	<div class="grid gap-3" aria-busy="true">
		{#each { length: 4 }, i (i)}
			<div class="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4">
				<Skeleton class="h-4 w-16" /><Skeleton class="h-4 w-40" />
			</div>
		{/each}
	</div>
{/if}
