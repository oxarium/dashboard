<script lang="ts">
	import { toApiError } from '#lib/api/errors.js';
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
	import { applyDatabase, metricsQuery, sizeDatabase } from './api';
	import { useDatabase } from './context.svelte';
	import GatedButton from './GatedButton.svelte';
	import { dbKeys } from './keys';

	/**
	 * A self-hosted server has no plans: its operator gives a database more memory, and says how
	 * long it may sit idle before it sleeps (database.md "Self-hosted servers"). The server checks
	 * the room first; a new memory restarts the database in place, a new sleep does not.
	 */
	const database = useDatabase();
	const shell = useShell();
	const db = $derived(database.db);

	const MIB = 1024 * 1024;
	const SIZES = [128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768].map((n) => n * MIB);
	/** 60 s to 24 h, or never; seconds as text for the select, "never" = null. */
	const SLEEPS = [300, 900, 3600, 21_600, 86_400];

	// The limit the database runs with comes with its metrics (the health card reads the same).
	const metrics = createQuery(() => metricsQuery(db.id, '24h'));
	const current = $derived(metrics.data?.limits.memory_bytes);
	const options = $derived(
		current && !SIZES.includes(current) ? [...SIZES, current].sort((a, b) => a - b) : SIZES
	);

	let chosen = $state<number>();
	const value = $derived(chosen ?? current);

	const currentSleep = $derived(db.sleep_after_s === null ? 'never' : String(db.sleep_after_s));
	let chosenSleep = $state<string>();
	const sleep = $derived(chosenSleep ?? currentSleep);
	const sleepOptions = $derived(
		[...new Set([...SLEEPS, ...(sleep === 'never' ? [] : [Number(sleep)])])].sort((a, b) => a - b)
	);
	const sleepLabel = (seconds: string) =>
		seconds === 'never'
			? m.compute_scale_sleep_never()
			: Number(seconds) % 3600 === 0
				? m.duration_hours({ count: Number(seconds) / 3600 })
				: m.duration_minutes({ count: Math.round(Number(seconds) / 60) });
	const ram = (size: number) => m.size_ram({ size: bytes(size) });

	const gate = $derived(
		shell.account.operator
			? database.gate('settings')
			: { allowed: false as const, reason: m.db_memory_needs_operator() }
	);

	const resized = $derived(Boolean(value) && value !== current);
	const slept = $derived(sleep !== currentSleep);

	let confirmOpen = $state(false);
	let pending = $state(false);
	let error = $state<string>();
	let fields = $state<Record<string, string>>({});

	function ask(event: SubmitEvent) {
		event.preventDefault();
		if (!gate.allowed || (!resized && !slept)) return;
		error = undefined;
		fields = {};
		// Only a new memory restarts the database: that one asks first.
		if (resized) confirmOpen = true;
		else void apply();
	}

	async function apply() {
		pending = true;
		try {
			applyDatabase(
				await sizeDatabase(db.id, {
					...(resized && value ? { memory_bytes: value } : {}),
					...(slept ? { sleep_after_s: sleep === 'never' ? null : Number(sleep) } : {})
				})
			);
			chosen = undefined;
			chosenSleep = undefined;
			void queryClient.invalidateQueries({ queryKey: dbKeys.database(db.id) });
			toast.success(m.settings_saved());
		} catch (err) {
			// No room on the server is the likely answer: its field says how much is left.
			const failure = toApiError(err);
			fields = failure.fields;
			if (Object.keys(fields).length === 0) error = failure.message;
			confirmOpen = false;
		} finally {
			pending = false;
		}
	}
</script>

<div id="db-memory" class="scroll-mt-20">
	<Card title={m.db_memory_and_sleep()}>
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
						<Select.Trigger
							id="db-memory-size"
							class="w-40 tabular-nums"
							aria-invalid={fields.memory_bytes ? true : undefined}
							aria-describedby={fields.memory_bytes ? 'db-memory-error' : undefined}
						>
							{value ? ram(value) : '…'}
						</Select.Trigger>
						<Select.Content>
							{#each options as size (size)}
								<Select.Item value={String(size)} label={ram(size)} class="tabular-nums">
									{ram(size)}
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				<div class="grid gap-1.5">
					<Label for="db-sleep">{m.db_sleep()}</Label>
					<Select.Root
						type="single"
						value={sleep}
						onValueChange={(next) => (chosenSleep = next)}
						disabled={!gate.allowed}
					>
						<Select.Trigger
							id="db-sleep"
							class="w-40"
							aria-invalid={fields.sleep_after_s ? true : undefined}
							aria-describedby={fields.sleep_after_s ? 'db-sleep-error' : undefined}
						>
							{sleepLabel(sleep)}
						</Select.Trigger>
						<Select.Content>
							{#each sleepOptions as option (option)}
								<Select.Item value={String(option)} label={sleepLabel(String(option))}>
									{sleepLabel(String(option))}
								</Select.Item>
							{/each}
							<Select.Item value="never" label={m.compute_scale_sleep_never()}>
								{m.compute_scale_sleep_never()}
							</Select.Item>
						</Select.Content>
					</Select.Root>
				</div>
				<GatedButton {gate} type="submit" disabled={pending || (!resized && !slept)}>
					{pending ? m.state_saving() : m.action_save()}
				</GatedButton>
			</div>
			{#if fields.memory_bytes}
				<p id="db-memory-error" class="text-sm text-danger-text">{fields.memory_bytes}</p>
			{/if}
			{#if fields.sleep_after_s}
				<p id="db-sleep-error" class="text-sm text-danger-text">{fields.sleep_after_s}</p>
			{/if}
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
