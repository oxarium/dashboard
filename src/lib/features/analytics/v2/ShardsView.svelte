<script lang="ts">
	import Paged from '#lib/components/ui/table/Paged.svelte';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { formatNumber, percentOf } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		healthOf,
		loadOf,
		rebuildShard,
		removeShard,
		shardsQuery,
		updateShard,
		v2Keys,
		type AnalyticsShard
	} from './api';
	import MoveEnvironment from './MoveEnvironment.svelte';
	import RepinShardDialog from './RepinShardDialog.svelte';

	/** The shard map (operators): every `oxa-analytics` instance, its load and its health. */
	const shards = createQuery(() => shardsQuery());

	const STATE = {
		active: { tone: 'ok', label: m.av2_shard_active },
		draining: { tone: 'waiting', label: m.av2_shard_draining },
		down: { tone: 'broken', label: m.av2_shard_down },
		retired: { tone: null, label: m.av2_shard_retired }
	} as const;

	async function act(work: () => Promise<unknown>, done: string) {
		try {
			await work();
			await queryClient.invalidateQueries({ queryKey: v2Keys.shards() });
			toast.success(done);
		} catch (error) {
			toastFailure(error);
		}
	}

	let removing = $state<AnalyticsShard | null>(null);
	let removeOpen = $state(false);
	let rebuilding = $state<AnalyticsShard | null>(null);
	let rebuildOpen = $state(false);
	let repinning = $state<AnalyticsShard | null>(null);
	let repinOpen = $state(false);
</script>

{#if shards.isPending}
	<RowsSkeleton rows={3} columns={6} />
{:else if shards.isError}
	<QueryError error={shards.error} retry={() => shards.refetch()} />
{:else if shards.data.length === 0}
	<EmptyState icon="server" title={m.av2_shards_empty()} />
{:else}
	<div class="grid grid-cols-[minmax(0,1fr)] gap-6">
		<Card title={m.av2_shards()} flush>
			<div class="relative overflow-x-auto">
				<Paged>
					<table class="w-full text-[13px]" data-testid="analytics-shards">
						<thead class="border-b border-line text-left text-gray-11">
							<tr>
								<th scope="col" class="py-2 pr-4 pl-5 font-medium">{m.field_name()}</th>
								<th scope="col" class="px-4 py-2 font-medium">{m.field_status()}</th>
								<th scope="col" class="px-4 py-2 text-right font-medium">
									{m.av2_shard_environments()}
								</th>
								<th scope="col" class="px-4 py-2 font-medium">{m.av2_shard_load()}</th>
								<th scope="col" class="px-4 py-2 text-right font-medium">
									{m.av2_shard_rate_now()}
								</th>
								<th scope="col" class="px-4 py-2 text-right font-medium">{m.av2_shard_memory()}</th>
								<th scope="col" class="px-4 py-2 font-medium">{m.av2_shard_upload()}</th>
								<th scope="col" class="w-10 py-2 pr-3 pl-2">
									<span class="sr-only">{m.field_actions()}</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{#each shards.data as shard (shard.id)}
								{@const health = healthOf(shard)}
								{@const load = loadOf(shard)}
								{@const state = STATE[shard.state]}
								<tr
									class="border-b border-line align-top last:border-0"
									data-testid="analytics-shard"
								>
									<td class="py-2.5 pr-4 pl-5">
										<div class="font-medium">{shard.name}</div>
										<div class="max-w-64 truncate font-mono text-[12px] text-gray-11">
											{shard.url}
										</div>
										{#if shard.tls_sha256}
											<div
												class="font-mono text-[12px] text-gray-11"
												title={shard.tls_sha256}
												data-testid="shard-pin"
											>
												<span class="sr-only">{m.av2_shard_pin()}:</span>
												{shard.tls_sha256.slice(0, 16)}…
											</div>
										{/if}
										{#if shard.region}<div class="text-gray-11">{shard.region}</div>{/if}
									</td>
									<td class="px-4 py-2.5">
										{#if state.tone}
											<StatePill tone={state.tone}>{state.label()}</StatePill>
										{:else}
											<span class="text-gray-11">{state.label()}</span>
										{/if}
										{#if shard.last_seen_at && shard.state === 'down'}
											<div class="mt-1 text-gray-11">
												<RelativeTime iso={shard.last_seen_at} />
											</div>
										{/if}
									</td>
									<td class="px-4 py-2.5 text-right tabular-nums">
										{formatNumber(shard.environments)}
									</td>
									<td class="px-4 py-2.5">
										<div class="flex items-center gap-2">
											<div class="h-1.5 w-20 rounded-full bg-gray-3" aria-hidden="true">
												<div
													class="h-full rounded-full {load > 0.85
														? 'bg-red'
														: 'bg-[var(--chart-1)]'}"
													style:width="{Math.min(1, load) * 100}%"
												></div>
											</div>
											<span class="tabular-nums">{percentOf(load)}</span>
										</div>
										<div class="mt-1 text-gray-11 tabular-nums">
											{bytes(health.disk_bytes ?? 0)} / {bytes(shard.capacity_bytes)}
										</div>
									</td>
									<td class="px-4 py-2.5 text-right tabular-nums">
										{formatNumber(Math.round(health.events_per_s ?? 0))}
										<div class="text-gray-11">/ {formatNumber(shard.capacity_events_s)}</div>
									</td>
									<td class="px-4 py-2.5 text-right tabular-nums">
										{health.pss_kib === undefined ? '–' : bytes(health.pss_kib * 1024)}
									</td>
									<td class="px-4 py-2.5">
										{#if health.bucket?.held}
											<span class="text-warning-text">{m.av2_shard_upload_held()}</span>
										{:else if health.bucket?.last_error}
											<span class="text-danger-text">{m.av2_shard_upload_failing()}</span>
											<div class="max-w-56 truncate text-gray-11" title={health.bucket.last_error}>
												{health.bucket.last_error}
											</div>
										{:else if health.bucket?.last_upload_at}
											<RelativeTime iso={health.bucket.last_upload_at} />
											{#if health.bucket.pending_flushes}
												<div class="text-gray-11">
													{m.av2_shard_pending({ count: health.bucket.pending_flushes })}
												</div>
											{/if}
										{:else}
											<span class="text-gray-11">–</span>
										{/if}
										{#if health.bucket?.expired_days}
											<div class="text-gray-11">
												{m.av2_shard_expired_days({ count: health.bucket.expired_days })}
											</div>
										{/if}
									</td>
									<td class="py-2 pr-3 pl-2">
										<DropdownMenu.Root>
											<DropdownMenu.Trigger>
												{#snippet child({ props })}
													<Button
														{...props}
														variant="ghost"
														size="icon-sm"
														aria-label="{m.field_actions()}: {shard.name}"
													>
														<EllipsisIcon aria-hidden="true" />
													</Button>
												{/snippet}
											</DropdownMenu.Trigger>
											<DropdownMenu.Content align="end">
												{#if shard.state === 'active'}
													<DropdownMenu.Item
														onSelect={() =>
															act(
																() => updateShard(shard.id, { state: 'draining' }),
																m.av2_shard_drain_started({ name: shard.name })
															)}
													>
														{m.av2_shard_drain()}
													</DropdownMenu.Item>
												{:else if shard.state === 'draining' || shard.state === 'retired'}
													<DropdownMenu.Item
														onSelect={() =>
															act(
																() => updateShard(shard.id, { state: 'active' }),
																m.av2_shard_activated({ name: shard.name })
															)}
													>
														{m.av2_shard_activate()}
													</DropdownMenu.Item>
												{/if}
												{#if shard.state === 'down'}
													<DropdownMenu.Item
														onSelect={() => {
															rebuilding = shard;
															rebuildOpen = true;
														}}
													>
														{m.av2_shard_rebuild()}
													</DropdownMenu.Item>
												{/if}
												{#if shard.tls_sha256}
													<DropdownMenu.Item
														onSelect={() => {
															repinning = shard;
															repinOpen = true;
														}}
													>
														{m.av2_shard_repin()}
													</DropdownMenu.Item>
												{/if}
												{#if shard.environments === 0 && shard.state !== 'retired'}
													<DropdownMenu.Item
														onSelect={() =>
															act(
																() => updateShard(shard.id, { state: 'retired' }),
																m.av2_shard_retired_done({ name: shard.name })
															)}
													>
														{m.av2_shard_retire()}
													</DropdownMenu.Item>
												{/if}
												{#if shard.environments === 0}
													<DropdownMenu.Separator />
													<DropdownMenu.Item
														class="text-danger-text"
														onSelect={() => {
															removing = shard;
															removeOpen = true;
														}}
													>
														{m.av2_shard_remove()}
													</DropdownMenu.Item>
												{/if}
											</DropdownMenu.Content>
										</DropdownMenu.Root>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</Paged>
			</div>
		</Card>

		<MoveEnvironment shards={shards.data} />
	</div>
{/if}

<ConfirmDialog
	bind:open={rebuildOpen}
	title={m.av2_shard_rebuild_title({ name: rebuilding?.name ?? '' })}
	description={m.av2_shard_rebuild_body()}
	confirmLabel={m.av2_shard_rebuild()}
	tone="default"
	onConfirm={async () => {
		if (!rebuilding) return;
		const shard = rebuilding;
		const answer = await rebuildShard(shard.id);
		await queryClient.invalidateQueries({ queryKey: v2Keys.shards() });
		toast.success(m.av2_shard_rebuild_started({ count: answer.environments }));
	}}
/>

<ConfirmDialog
	bind:open={removeOpen}
	title={m.av2_shard_remove_title({ name: removing?.name ?? '' })}
	confirmLabel={m.av2_shard_remove()}
	onConfirm={async () => {
		if (!removing) return;
		await removeShard(removing.id);
		await queryClient.invalidateQueries({ queryKey: v2Keys.shards() });
		toast.success(m.av2_shard_removed());
	}}
/>

<RepinShardDialog bind:open={repinOpen} shard={repinning} />
