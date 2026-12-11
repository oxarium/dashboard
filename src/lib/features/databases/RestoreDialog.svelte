<script lang="ts">
	import { describeError, hasCode } from '#lib/api/errors.js';
	import type { Backup, BackupList } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { dateTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { applyDatabase, refreshDatabase, restoreDatabase } from './api';
	import { useDatabase } from './context.svelte';
	import { checkRestoreTime, inputBounds, timeZoneLabel, type TimeError } from './restore';

	/**
	 * Restore to a point in time (inside the window, in the viewer's time zone) or to a backup.
	 * Replaces the current data, so the ref must be typed. Input survives errors.
	 */
	let {
		open = $bindable(false),
		backups,
		preselect = null
	}: { open?: boolean; backups: BackupList; preselect?: Backup | null } = $props();

	const database = useDatabase();
	const db = $derived(database.db);
	const window = $derived({
		earliest: backups.earliest_restore_at,
		latest: backups.latest_restore_at
	});
	const bounds = $derived(inputBounds(window));
	const canTime = $derived(backups.mode === 'pitr' && bounds !== null);
	const newestFirst = $derived(
		[...backups.data].sort((a, b) => Date.parse(b.finished_at) - Date.parse(a.finished_at))
	);

	let mode = $state<'time' | 'backup'>('time');
	let time = $state('');
	let backup = $state('');
	let typed = $state('');
	let pending = $state(false);
	let timeError = $state<string>();
	let formError = $state<string>();
	const zone = $derived(timeZoneLabel());

	// Fresh defaults each time it opens (the latest point, or the chosen backup); later refetches
	// of the window never overwrite what was typed.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			mode = preselect || !canTime ? 'backup' : 'time';
			time = bounds?.max ?? '';
			backup = preselect?.name ?? newestFirst[0]?.name ?? '';
			typed = '';
			timeError = undefined;
			formError = undefined;
		});
	});

	function timeMessage(error: TimeError): string {
		switch (error) {
			case 'required':
				return m.field_required();
			case 'invalid':
				return m.db_restore_invalid();
			case 'before_window':
				return m.db_restore_before({ time: dateTime(window.earliest!) });
			case 'after_window':
				return m.db_restore_after({ time: dateTime(window.latest!) });
			case 'no_window':
				return m.db_restore_window_none();
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending || typed !== db.ref) return;
		timeError = undefined;
		formError = undefined;
		let target: { time: string } | { backup: string };
		if (mode === 'time') {
			const check = checkRestoreTime(time, window);
			if (!check.ok) {
				timeError = timeMessage(check.error);
				return;
			}
			target = { time: check.iso };
		} else {
			if (!backup) {
				formError = m.field_required();
				return;
			}
			target = { backup };
		}
		pending = true;
		try {
			const result = await restoreDatabase(db.id, target, typed);
			if (result.kind === 'pending') {
				toast.info(m.db_change_pending());
			} else {
				applyDatabase(result.value);
				toast.success(m.db_restore_started({ ref: db.ref }));
			}
			open = false;
			void refreshDatabase(db);
		} catch (error) {
			if (hasCode(error, 'restore_target_out_of_range') && mode === 'time') {
				timeError = describeError(error);
			} else {
				formError = describeError(error);
			}
		} finally {
			pending = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<form class="grid gap-4" onsubmit={submit} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.db_restore_title({ ref: db.ref })}</Dialog.Title>
			</Dialog.Header>

			{#if canTime && backups.data.length > 0}
				<div class="grid grid-cols-2 gap-1 rounded-lg bg-gray-3 p-1" role="radiogroup">
					{#each [{ value: 'time' as const, label: m.db_restore_to_time() }, { value: 'backup' as const, label: m.db_restore_to_backup() }] as option (option.value)}
						<label
							class="flex cursor-pointer items-center justify-center rounded-md px-2 py-1 text-sm has-checked:bg-surface has-checked:font-medium has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring"
						>
							<input
								type="radio"
								name="restore-mode"
								value={option.value}
								checked={mode === option.value}
								onchange={() => (mode = option.value)}
								class="sr-only"
							/>
							{option.label}
						</label>
					{/each}
				</div>
			{/if}

			{#if mode === 'time'}
				<Field id="restore-time" label={m.db_restore_time()} error={timeError}>
					{#snippet children(props)}
						<Input
							{...props}
							type="datetime-local"
							step="1"
							min={bounds?.min}
							max={bounds?.max}
							bind:value={time}
							class="tabular-nums"
						/>
					{/snippet}
				</Field>
				<p class="-mt-2 grid gap-0.5 text-sm text-gray-11">
					<span>{m.db_restore_zone({ zone })}</span>
					{#if window.earliest && window.latest}
						<span>
							{m.db_window_range({ from: dateTime(window.earliest), to: dateTime(window.latest) })}
						</span>
					{/if}
				</p>
			{:else}
				<div class="grid gap-1.5">
					<Label for="restore-backup">{m.db_restore_backup()}</Label>
					<select
						id="restore-backup"
						onchange={(event) => (backup = event.currentTarget.value)}
						class="h-8 rounded-lg border border-line-strong bg-surface px-2 text-sm"
					>
						{#each newestFirst as item (item.name)}
							<option value={item.name} selected={item.name === backup}>
								{dateTime(item.finished_at)} · {item.name}
							</option>
						{/each}
					</select>
				</div>
			{/if}

			<p
				class="flex items-start gap-2 rounded-lg border border-warning-line bg-warning-subtle px-3 py-2 text-sm text-warning-text"
			>
				<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
				{m.db_restore_hint()}
			</p>

			<div class="grid gap-1.5">
				<Label for="restore-confirm" class="wrap-anywhere">
					{m.confirm_type_name({ name: db.ref })}
				</Label>
				<Input
					id="restore-confirm"
					bind:value={typed}
					autocomplete="off"
					spellcheck={false}
					autocapitalize="off"
					class="font-mono"
				/>
			</div>

			<FormError message={formError} />
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" variant="destructive-solid" disabled={typed !== db.ref || pending}>
					{pending ? m.state_working() : m.db_restore()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
