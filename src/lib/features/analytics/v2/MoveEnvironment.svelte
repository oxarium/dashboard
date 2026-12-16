<script lang="ts">
	import { ApiError } from '#lib/api/client.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { moveEnvironment, placementQuery, v2Keys, type AnalyticsShard } from './api';
	import { INPUT, SELECT } from './ScopeBar.svelte';

	/** One environment's shard, and moving it to another with no event lost. */
	let { shards }: { shards: AnalyticsShard[] } = $props();

	const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
	let typed = $state('');
	let looked = $state('');
	let target = $state('');
	let moving = $state(false);

	const placement = createQuery(() => placementQuery(looked, looked !== ''));
	const unplaced = $derived(placement.error instanceof ApiError && placement.error.status === 404);
	const nameOf = (id: string | null | undefined) =>
		shards.find((shard) => shard.id === id)?.name ?? id ?? '–';
	const targets = $derived(
		shards.filter((shard) => shard.state === 'active' && shard.id !== placement.data?.shard_id)
	);
	const PHASE = { copying: m.av2_phase_copying, sealing: m.av2_phase_sealing };

	function look(event: SubmitEvent) {
		event.preventDefault();
		if (UUID.test(typed.trim())) looked = typed.trim().toLowerCase();
	}

	async function move() {
		if (!target || !looked) return;
		moving = true;
		try {
			await moveEnvironment(looked, target);
			await queryClient.invalidateQueries({ queryKey: v2Keys.placement(looked) });
			toast.success(m.av2_move_started({ name: nameOf(target) }));
			target = '';
		} catch (error) {
			toastFailure(error);
		} finally {
			moving = false;
		}
	}
</script>

<Card title={m.av2_move_title()}>
	<div class="grid gap-4">
		<form class="flex flex-wrap items-center gap-2" onsubmit={look}>
			<input
				class="{INPUT} w-[22rem] max-w-full font-mono"
				bind:value={typed}
				placeholder="0193…"
				aria-label={m.av2_move_environment()}
				autocomplete="off"
				spellcheck="false"
			/>
			<Button type="submit" variant="outline" size="sm" disabled={!UUID.test(typed.trim())}>
				{m.av2_move_look()}
			</Button>
		</form>

		{#if looked}
			{#if placement.isPending}
				<p class="text-sm text-gray-11">{m.state_working()}</p>
			{:else if unplaced}
				<p class="text-sm text-gray-11">{m.av2_move_unplaced()}</p>
			{:else if placement.isError}
				<QueryError error={placement.error} retry={() => placement.refetch()} />
			{:else}
				{@const p = placement.data}
				<dl
					class="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1.5 text-[13px]"
					data-testid="analytics-placement"
				>
					<dt class="text-gray-11">{m.av2_move_shard()}</dt>
					<dd class="font-medium">{nameOf(p.shard_id)}</dd>
					<dt class="text-gray-11">{m.field_status()}</dt>
					<dd>
						{#if p.state === 'moving'}
							{m.av2_move_moving({
								name: nameOf(p.target_shard_id),
								phase: p.phase ? PHASE[p.phase]() : ''
							})}
						{:else}
							{m.av2_shard_active()}
						{/if}
					</dd>
				</dl>
				{#if p.state === 'active'}
					<div class="flex flex-wrap items-center gap-2">
						<select class={SELECT} bind:value={target} aria-label={m.av2_move_to()}>
							<option value="" disabled>{m.av2_move_to()}</option>
							{#each targets as shard (shard.id)}
								<option value={shard.id}>{shard.name}</option>
							{/each}
						</select>
						<Button size="sm" onclick={move} disabled={!target || moving}>
							{moving ? m.state_working() : m.av2_move()}
						</Button>
					</div>
				{/if}
			{/if}
		{/if}
	</div>
</Card>
