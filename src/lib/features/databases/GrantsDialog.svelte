<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { dbKeys } from './keys';
	import { queryClient } from '#lib/api/query-client.js';
	import type { WorkspaceDatabaseAccess } from '#lib/api/types.js';
	import { GRANT_PRIVILEGES } from './constants';
	import FormError from '#lib/components/common/FormError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import { tick, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { putWorkspaceAccess } from './api';
	import { checkGrants, toGrants, type GrantRow } from './grants';

	/** Grants editor for one project: tables in `shared` and what its role may do with each. */
	let {
		open = $bindable(false),
		workspaceId,
		access
	}: { open?: boolean; workspaceId: string; access: WorkspaceDatabaseAccess | null } = $props();

	let nextId = 1;
	let rows = $state<GrantRow[]>([]);
	let submitted = $state(false);
	let pending = $state(false);
	let error = $state<string>();
	let listEl = $state<HTMLUListElement | null>(null);

	$effect(() => {
		if (!open) return;
		untrack(() => {
			rows = (access?.grants ?? []).map((grant) => ({
				id: nextId++,
				table: grant.table,
				privileges: [...grant.privileges]
			}));
			submitted = false;
			error = undefined;
		});
	});

	const errors = $derived(checkGrants(rows));

	async function addRow() {
		rows = [...rows, { id: nextId++, table: '', privileges: ['select'] }];
		await tick();
		listEl?.querySelector<HTMLInputElement>('li:last-child input[type="text"]')?.focus();
	}

	function togglePrivilege(
		row: GrantRow,
		privilege: (typeof GRANT_PRIVILEGES)[number],
		on: boolean
	) {
		row.privileges = on
			? [...row.privileges, privilege]
			: row.privileges.filter((p) => p !== privilege);
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!access || pending) return;
		submitted = true;
		if (errors.size > 0) {
			listEl?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
			return;
		}
		pending = true;
		error = undefined;
		try {
			const saved = await putWorkspaceAccess(workspaceId, access.project_id, toGrants(rows));
			queryClient.setQueryData<WorkspaceDatabaseAccess[]>(
				dbKeys.workspaceDatabaseAccess(workspaceId),
				(list) => list?.map((item) => (item.project_id === saved.project_id ? saved : item))
			);
			toast.success(m.wsdb_access_saved({ project: access.project_name }));
			open = false;
		} catch (err) {
			error = describeError(err);
		} finally {
			pending = false;
		}
	}

	const tableError = (code: 'invalid' | 'duplicate' | 'required' | undefined) =>
		code === 'invalid'
			? m.wsdb_table_invalid()
			: code === 'duplicate'
				? m.wsdb_table_duplicate()
				: code === 'required'
					? m.field_required()
					: undefined;
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-2xl">
		<form class="grid gap-4" onsubmit={submit} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.wsdb_grants_title({ project: access?.project_name ?? '' })}</Dialog.Title>
				<Dialog.Description class="font-mono">{access?.role}</Dialog.Description>
			</Dialog.Header>

			{#if rows.length === 0}
				<p class="rounded-lg border border-dashed px-3 py-3 text-sm text-gray-11">
					{m.wsdb_grants_none()}
				</p>
			{/if}
			<ul class="grid gap-2" bind:this={listEl}>
				{#each rows as row, index (row.id)}
					{@const rowError = submitted ? errors.get(row.id) : undefined}
					{@const message = tableError(rowError?.table)}
					<li class="grid gap-1">
						<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
							<div class="flex min-w-0 flex-1 items-center gap-1.5">
								<span class="font-mono text-[13px] text-gray-11" aria-hidden="true">shared.</span>
								<Input
									type="text"
									bind:value={row.table}
									aria-label="{m.wsdb_table()} {index + 1}"
									aria-invalid={message ? true : undefined}
									aria-describedby={message ? `grant-${row.id}-error` : undefined}
									autocomplete="off"
									spellcheck={false}
									autocapitalize="off"
									class="min-w-32 flex-1 font-mono"
								/>
							</div>
							<fieldset class="flex flex-wrap items-center gap-3">
								<legend class="sr-only">
									{m.wsdb_privileges_for({ table: row.table || `${m.wsdb_table()} ${index + 1}` })}
								</legend>
								{#each GRANT_PRIVILEGES as privilege (privilege)}
									<label class="flex items-center gap-1.5 font-mono text-[12.5px]">
										<Checkbox
											checked={row.privileges.includes(privilege)}
											onCheckedChange={(checked) => togglePrivilege(row, privilege, checked)}
										/>
										{privilege}
									</label>
								{/each}
							</fieldset>
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label={m.wsdb_remove_table({ table: row.table || String(index + 1) })}
								onclick={() => (rows = rows.filter((r) => r.id !== row.id))}
							>
								<XIcon aria-hidden="true" />
							</Button>
						</div>
						{#if message || rowError?.privileges}
							<p id="grant-{row.id}-error" class="text-sm text-danger-text">
								{message ?? m.wsdb_privileges_required()}
							</p>
						{/if}
					</li>
				{/each}
			</ul>
			<div>
				<Button variant="outline" size="sm" onclick={addRow}>
					<PlusIcon aria-hidden="true" />
					{m.wsdb_add_table()}
				</Button>
			</div>

			<FormError message={error} />
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={pending}>
					{pending ? m.state_saving() : m.action_save()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
