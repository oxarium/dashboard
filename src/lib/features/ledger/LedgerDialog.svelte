<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { createLedger, LEDGER_NAME, ledgerKeys, updateLedger, type Ledger } from './api';
	import Choice from './Choice.svelte';
	import { ledgerFloor, parseLedgerAmount } from './units';

	/**
	 * A new ledger, or with `editing` its floor and who may add to it. What an amount means
	 * (unit, decimal places) and who shares the ledger never change after the first entry could
	 * have been written, so those are asked once.
	 */
	let {
		open = $bindable(false),
		workspaceId,
		projects,
		editing
	}: {
		open?: boolean;
		workspaceId: string;
		projects: { id: string; name: string }[];
		editing?: Ledger | undefined;
	} = $props();

	let name = $state('');
	let unit = $state('');
	let scale = $state('0');
	let scope = $state<Ledger['scope']>('workspace');
	let projectId = $state('');
	let negative = $state(false);
	let floor = $state('');
	let creditBy = $state<Ledger['credit_by']>('admins');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const places = $derived(editing ? editing.scale : /^[0-6]$/.test(scale) ? Number(scale) : 0);

	$effect(() => {
		if (!open) return;
		name = editing?.name ?? '';
		unit = editing?.unit ?? '';
		scale = String(editing?.scale ?? 0);
		scope = editing?.scope ?? 'workspace';
		projectId = editing?.project_id ?? '';
		negative = editing?.allow_negative ?? false;
		// Empty means no lowest balance (also what a ledger made through the API may carry).
		const lowest = editing ? ledgerFloor(editing) : 0;
		floor = editing && lowest !== null && lowest < 0 ? String(-lowest / 10 ** editing.scale) : '';
		creditBy = editing?.credit_by ?? 'admins';
		form.error = undefined;
		form.fields = {};
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const label = unit.trim();
		// Typed as a positive amount ("how far below zero"); a leading minus is accepted too. Empty
		// with negative balances allowed: no lowest balance at all.
		const typed = floor.trim().replace(/^[-−]/, '');
		const unlimited = negative && typed === '';
		const depth = negative && !unlimited ? parseLedgerAmount(typed, places) : 0;
		const errors: Record<string, string> = {};
		if (!editing) {
			if (!LEDGER_NAME.test(name)) errors.name = m.ledger_name_invalid();
			if (!label) errors.unit = m.field_required();
			if (!/^[0-6]$/.test(scale)) errors.scale = m.field_required();
			if (scope === 'project' && !projectId) errors.project_id = m.field_required();
		}
		if (negative && depth === null) errors.min_balance = m.ledger_min_invalid();
		if (!form.setFields(errors)) return;
		const rules = {
			allow_negative: negative,
			...(unlimited ? {} : { min_balance: depth ? -depth : 0 }),
			credit_by: creditBy
		};
		await form.run(
			async () => {
				if (editing) await updateLedger(workspaceId, editing.name, rules);
				else
					await createLedger(workspaceId, {
						name,
						unit: label,
						scale: places,
						scope,
						...(scope === 'project' ? { project_id: projectId } : {}),
						...rules
					});
				await queryClient.invalidateQueries({ queryKey: ledgerKeys.list(workspaceId) });
				toast.success(editing ? m.ledger_saved({ name }) : m.ledger_created({ name }));
				open = false;
			},
			{
				onError: (error) => {
					if (error.code !== 'name_taken') return false;
					form.setFields({ name: m.ledger_name_taken() });
					return true;
				}
			}
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{editing ? m.ledger_edit() : m.ledger_new()}</Dialog.Title>
				{#if !editing}
					<Dialog.Description>{m.ledger_fixed_note()}</Dialog.Description>
				{/if}
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#if !editing}
				<Field id="ledger-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={name}
							placeholder="credits"
							maxlength={30}
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							class="font-mono text-[13px]"
							oninput={() => form.clear('name')}
						/>
					{/snippet}
				</Field>
				<div class="grid grid-cols-2 gap-4">
					<Field id="ledger-unit" label={m.ledger_unit()} error={form.fields.unit}>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={unit}
								placeholder="credits"
								maxlength={12}
								autocomplete="off"
								oninput={() => form.clear('unit')}
							/>
						{/snippet}
					</Field>
					<Field id="ledger-scale" label={m.ledger_scale()} error={form.fields.scale}>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={scale}
								inputmode="numeric"
								maxlength={1}
								autocomplete="off"
								class="tabular-nums"
								oninput={() => form.clear('scale')}
							/>
						{/snippet}
					</Field>
				</div>
				<Choice
					bind:value={scope}
					name="ledger-scope"
					legend={m.ledger_scope()}
					options={[
						{ value: 'workspace', label: m.ledger_scope_workspace() },
						{ value: 'project', label: m.ledger_scope_project() }
					]}
				/>
				{#if scope === 'project'}
					<div class="grid gap-1.5">
						<Label id="ledger-project-label">{m.ledger_project()}</Label>
						<Select.Root
							type="single"
							value={projectId}
							onValueChange={(value) => {
								projectId = value;
								form.clear('project_id');
							}}
						>
							<Select.Trigger
								class="w-full"
								aria-labelledby="ledger-project-label"
								aria-invalid={form.fields.project_id ? 'true' : undefined}
							>
								{projects.find((p) => p.id === projectId)?.name ?? ''}
							</Select.Trigger>
							<Select.Content>
								{#each projects as project (project.id)}
									<Select.Item value={project.id} label={project.name}>{project.name}</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
						{#if form.fields.project_id}
							<p class="text-[13px] text-danger-text">{form.fields.project_id}</p>
						{/if}
					</div>
				{/if}
			{/if}
			<Choice
				bind:value={creditBy}
				name="ledger-credit-by"
				legend={m.ledger_credit_by()}
				options={[
					{ value: 'admins', label: m.ledger_credit_admins() },
					{ value: 'projects', label: m.ledger_credit_projects() }
				]}
			/>
			<div class="grid gap-3">
				<div class="flex items-center gap-3">
					<span id="ledger-negative" class="flex-1 text-sm font-medium">
						{m.ledger_allow_negative()}
					</span>
					<Switch
						checked={negative}
						labelledby="ledger-negative"
						onchange={(next) => (negative = next)}
					/>
				</div>
				{#if negative}
					<Field
						id="ledger-floor"
						label={m.ledger_min_balance({ unit: unit.trim() || '…' })}
						error={form.fields.min_balance}
					>
						{#snippet children(props)}
							<div class="relative">
								<span
									class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-11"
									aria-hidden="true"
								>
									−
								</span>
								<Input
									{...props}
									bind:value={floor}
									inputmode="decimal"
									maxlength={16}
									placeholder={m.ledger_no_floor()}
									autocomplete="off"
									class="pl-7 tabular-nums"
									oninput={() => form.clear('min_balance')}
								/>
							</div>
						{/snippet}
					</Field>
				{/if}
			</div>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : editing ? m.action_save() : m.ledger_new()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
