<script lang="ts">
	import { describeError, hasCode } from '#lib/api/errors.js';
	import { dbKeys } from './keys';
	import { queryClient } from '#lib/api/query-client.js';
	import type { AdminDatabase, FleetNode } from '#lib/api/types.js';
	import FormError from '#lib/components/common/FormError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { moveDatabase } from './api';

	/**
	 * Operators move a database to another server of its pool, or let the scheduler pick.
	 * `force` (restore from backup storage) is offered only when the current server is down.
	 */
	let {
		open = $bindable(false),
		db,
		nodes,
		currentDown
	}: { open?: boolean; db: AdminDatabase; nodes: FleetNode[]; currentDown: boolean } = $props();

	const pool = $derived(db.tier === 'paid' ? 'db-paid' : 'db-free');
	const targets = $derived(
		nodes.filter(
			(n) =>
				n.pool === pool && n.id !== db.node_id && n.status === 'ready' && n.health === 'healthy'
		)
	);

	let target = $state('');
	let force = $state(false);
	let pending = $state(false);
	let error = $state<string>();

	$effect(() => {
		if (!open) return;
		untrack(() => {
			target = '';
			force = false;
			error = undefined;
		});
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending) return;
		pending = true;
		error = undefined;
		try {
			const moved = await moveDatabase(db.id, {
				node_id: target || null,
				force: currentDown && force
			});
			queryClient.setQueryData(dbKeys.adminDatabase(db.id), moved);
			void queryClient.invalidateQueries({ queryKey: dbKeys.adminDatabasesAll });
			toast.success(m.admin_db_move_started({ ref: db.ref }));
			open = false;
		} catch (err) {
			error =
				currentDown && !force && hasCode(err, 'conflict', 'database_busy')
					? m.admin_db_move_down()
					: describeError(err);
		} finally {
			pending = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form class="grid gap-4" onsubmit={submit}>
			<Dialog.Header>
				<Dialog.Title>{m.admin_db_move_title({ ref: db.ref })}</Dialog.Title>
			</Dialog.Header>

			<fieldset class="grid gap-1.5">
				<legend class="mb-1.5 text-sm font-medium">{m.admin_db_move_target()}</legend>
				<label
					class="flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm hover:bg-gray-2 has-checked:border-foreground"
				>
					<input
						type="radio"
						name="move-target"
						value=""
						checked={target === ''}
						onchange={() => (target = '')}
						class="accent-foreground"
					/>
					{m.admin_db_move_auto()}
				</label>
				{#each targets as node (node.id)}
					<label
						class="flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm hover:bg-gray-2 has-checked:border-foreground"
					>
						<input
							type="radio"
							name="move-target"
							value={node.id}
							checked={target === node.id}
							onchange={() => (target = node.id)}
							class="accent-foreground"
						/>
						<span class="font-mono text-[13px]">{node.hostname}</span>
						<span class="ml-auto text-xs text-gray-11">{node.pool}</span>
					</label>
				{/each}
			</fieldset>

			{#if currentDown}
				<div class="grid gap-2 rounded-lg border border-warning-line bg-warning-subtle px-3 py-2.5">
					<label class="flex items-center gap-2.5 text-sm font-medium">
						<Checkbox bind:checked={force} />
						{m.admin_db_move_force()}
					</label>
					<p class="flex items-start gap-2 text-sm text-warning-text">
						<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
						{m.admin_db_move_force_hint()}
					</p>
				</div>
			{/if}

			<FormError message={error} />
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={pending}>
					{pending ? m.state_working() : m.admin_db_move()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
