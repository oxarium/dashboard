<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import { Label } from '#lib/components/ui/label/index.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { applyDatabase, metricsQuery, resizeDatabase } from './api';
	import { useDatabase } from './context.svelte';
	import GatedButton from './GatedButton.svelte';
	import { dbKeys } from './keys';

	/**
	 * A self-hosted server has no plans: its operator gives a database more memory here. The
	 * server checks the room first; the database restarts in place with the new limit.
	 */
	const database = useDatabase();
	const shell = useShell();
	const db = $derived(database.db);

	const MIB = 1024 * 1024;
	const SIZES = [128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768].map((n) => n * MIB);

	// The limit the database runs with comes with its metrics (the health card reads the same).
	const metrics = createQuery(() => metricsQuery(db.id, '24h'));
	const current = $derived(metrics.data?.limits.memory_bytes);
	const options = $derived(
		current && !SIZES.includes(current) ? [...SIZES, current].sort((a, b) => a - b) : SIZES
	);

	let chosen = $state<number>();
	const value = $derived(chosen ?? current);

	const gate = $derived(
		shell.account.operator
			? database.gate('settings')
			: { allowed: false as const, reason: m.db_memory_needs_operator() }
	);

	let confirmOpen = $state(false);
	let error = $state<string>();

	function ask(event: SubmitEvent) {
		event.preventDefault();
		if (!gate.allowed || !value || value === current) return;
		error = undefined;
		confirmOpen = true;
	}

	async function apply() {
		if (!value) return;
		try {
			applyDatabase(await resizeDatabase(db.id, value));
			chosen = undefined;
			void queryClient.invalidateQueries({ queryKey: dbKeys.database(db.id) });
			toast.success(m.settings_saved());
		} catch (err) {
			// No room on the server is the likely answer: it says how much is left.
			error = describeError(err);
			confirmOpen = false;
		}
	}
</script>

<div id="db-memory" class="scroll-mt-20">
	<Card title={m.db_memory()}>
		<form class="grid gap-3" onsubmit={ask} novalidate>
			<div class="flex flex-wrap items-end gap-3">
				<div class="grid gap-1.5">
					<Label for="db-memory-size">{m.db_memory_limit()}</Label>
					<Select.Root
						type="single"
						value={value ? String(value) : ''}
						onValueChange={(next) => (chosen = Number(next))}
						disabled={!gate.allowed || !current}
					>
						<Select.Trigger id="db-memory-size" class="w-40 tabular-nums">
							{value ? bytes(value) : '…'}
						</Select.Trigger>
						<Select.Content>
							{#each options as size (size)}
								<Select.Item value={String(size)} label={bytes(size)} class="tabular-nums">
									{bytes(size)}
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				<GatedButton {gate} type="submit" disabled={!value || value === current}>
					{m.action_save()}
				</GatedButton>
			</div>
			{#if error}
				<p class="text-sm text-danger-text" role="alert">{error}</p>
			{/if}
		</form>
	</Card>
</div>

<ConfirmDialog
	bind:open={confirmOpen}
	tone="default"
	title={m.db_memory_confirm_title({ size: value ? bytes(value) : '' })}
	description={m.db_memory_confirm_body()}
	confirmLabel={m.db_memory_confirm({ size: value ? bytes(value) : '' })}
	onConfirm={apply}
/>
