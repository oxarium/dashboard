<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { dbKeys } from '#lib/features/databases/keys.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import XIcon from '@lucide/svelte/icons/x';
	import { toast } from 'svelte-sonner';
	import { untrack } from 'svelte';
	import { ident, runStatements } from './sql';

	/**
	 * A new table, written as SQL the person can read before it runs. Row level security is on
	 * unless turned off; with the project's automatic RLS on, turning it off adds `disable row level
	 * security` right after `create table`, since the server switches it on for every new table.
	 * A ready policy can open it. The statements run one by one, in an order that fails closed: a
	 * table without its RLS or its policy is closed to the Data API.
	 */
	let {
		open = $bindable(false),
		databaseId,
		apiOn,
		autoRls,
		serverBypassesRls,
		schemas,
		oncreated
	}: {
		open?: boolean;
		databaseId: string;
		apiOn: boolean;
		autoRls: boolean;
		/** While the app's own server obeys RLS, a new table needs a policy for it too. */
		serverBypassesRls: boolean | null;
		schemas: string[];
		oncreated: (schema: string, table: string) => void;
	} = $props();

	const TYPES = ['text', 'integer', 'bigint', 'numeric', 'boolean', 'timestamptz', 'uuid', 'jsonb'];
	const POLICIES = ['none', 'owner', 'signed_in_read', 'everyone_read'] as const;
	type PolicyChoice = (typeof POLICIES)[number];
	const POLICY_LABEL: Record<PolicyChoice, () => string> = {
		none: m.data_api_policy_none,
		owner: m.data_api_policy_owner,
		signed_in_read: m.data_api_policy_signed_in_read,
		everyone_read: m.data_api_policy_everyone_read
	};

	/** One line under the choice: what it lets whom do. */
	const POLICY_LINE: Record<PolicyChoice, () => string> = {
		none: m.data_api_no_policy_line,
		owner: m.data_api_policy_owner_line,
		signed_in_read: m.data_api_policy_signed_in_read_line,
		everyone_read: m.data_api_policy_everyone_read_line
	};
	let schema = $state('public');
	let name = $state('');
	let columns = $state<{ name: string; type: string }[]>([{ name: '', type: 'text' }]);
	let rls = $state(true);
	let policy = $state<PolicyChoice>('none');
	let forServer = $state(true);
	const askServer = $derived(serverBypassesRls === false);

	// A fresh form each time it opens; a refetch of the schemas while it is open changes nothing.
	$effect(() => {
		if (!open) return;
		const names = untrack(() => schemas);
		schema = names.includes('public') ? 'public' : (names[0] ?? 'public');
		name = '';
		columns = [{ name: '', type: 'text' }];
		rls = true;
		policy = 'none';
		forServer = true;
	});

	const table = $derived(`${ident(schema)}.${ident(name.trim() || 'table_name')}`);
	const statements = $derived.by(() => {
		const owned = rls && policy === 'owner';
		const defs = [
			'id uuid primary key default gen_random_uuid()',
			'created_at timestamptz not null default now()',
			...(owned ? ['user_id uuid not null default auth.uid()'] : []),
			...columns
				.filter((column) => column.name.trim())
				.map((column) => `${ident(column.name.trim())} ${column.type}`)
		];
		const out = [`create table ${table} (${defs.join(', ')});`];
		if (!rls) {
			if (apiOn && autoRls) out.push(`alter table ${table} disable row level security;`);
			return out;
		}
		out.push(`alter table ${table} enable row level security;`);
		if (policy === 'owner') {
			out.push(
				`create policy "Owner can do everything" on ${table} for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));`,
				`create index on ${table} (user_id);`
			);
		} else if (policy === 'signed_in_read') {
			out.push(
				`create policy "Signed-in users can read" on ${table} for select to authenticated using (true);`
			);
		} else if (policy === 'everyone_read') {
			out.push(
				`create policy "Everyone can read" on ${table} for select to anon, authenticated using (true);`
			);
		}
		if (askServer && forServer)
			out.push(
				`create policy "App server" on ${table} for all to app using (true) with check (true);`
			);
		return out;
	});

	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (!formEl?.reportValidity()) return;
		await form.run(async () => {
			const outcome = await runStatements(databaseId, statements);
			void queryClient.invalidateQueries({ queryKey: dbKeys.schema(databaseId) });
			open = false;
			if (outcome === 'pending') {
				toast.info(m.db_change_pending());
				return;
			}
			toast.success(m.db_table_created({ name: name.trim() }));
			oncreated(schema, name.trim());
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-2xl">
		<form bind:this={formEl} class="grid gap-5" onsubmit={create} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.db_table_new()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />

			<div class="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
				<div class="grid gap-1.5">
					<Label id="new-table-schema">{m.db_schema()}</Label>
					<Select.Root type="single" bind:value={schema}>
						<Select.Trigger class="w-full font-mono" aria-labelledby="new-table-schema">
							{schema}
						</Select.Trigger>
						<Select.Content>
							{#each schemas as option (option)}
								<Select.Item value={option} label={option} class="font-mono">{option}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				<div class="grid gap-1.5">
					<Label for="new-table-name">{m.field_name()}</Label>
					<Input
						id="new-table-name"
						bind:value={name}
						required
						pattern="[A-Za-z_][A-Za-z0-9_]*"
						maxlength={63}
						autocomplete="off"
						spellcheck={false}
						class="font-mono"
					/>
				</div>
			</div>

			<fieldset class="grid gap-2">
				<legend class="mb-1.5 text-sm font-medium">{m.db_columns()}</legend>
				<ul class="grid gap-2 text-[13px]">
					{#each ['id uuid', 'created_at timestamptz', ...(rls && policy === 'owner' ? ['user_id uuid'] : [])] as fixed (fixed)}
						<li class="flex h-8 items-center gap-3 px-3 font-mono text-gray-11">{fixed}</li>
					{/each}
					{#each columns as column, i (i)}
						<li class="flex items-center gap-2">
							<Input
								bind:value={column.name}
								aria-label="{m.db_column_name()} {i + 1}"
								pattern="[A-Za-z_][A-Za-z0-9_]*"
								maxlength={63}
								autocomplete="off"
								spellcheck={false}
								class="min-w-0 flex-1 font-mono"
							/>
							<Select.Root type="single" bind:value={column.type}>
								<Select.Trigger class="w-36 font-mono" aria-label="{m.db_column_type()} {i + 1}">
									{column.type}
								</Select.Trigger>
								<Select.Content>
									{#each TYPES as type (type)}
										<Select.Item value={type} label={type} class="font-mono">{type}</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label="{m.action_remove()} {column.name || i + 1}"
								onclick={() => (columns = columns.filter((_, j) => j !== i))}
							>
								<XIcon aria-hidden="true" />
							</Button>
						</li>
					{/each}
				</ul>
				<div>
					<Button
						variant="outline"
						size="sm"
						onclick={() => (columns = [...columns, { name: '', type: 'text' }])}
					>
						{m.db_column_add()}
					</Button>
				</div>
			</fieldset>

			<div class="grid gap-3 border-t border-line pt-4">
				<div class="flex items-center gap-3">
					<span id="new-table-rls" class="flex-1 text-sm font-medium">{m.data_api_rls()}</span>
					<Switch
						checked={rls}
						labelledby="new-table-rls"
						describedby={rls ? undefined : 'new-table-rls-off'}
						onchange={(next) => (rls = next)}
					/>
				</div>
				{#if !rls}
					<p id="new-table-rls-off" class="text-sm text-gray-11" data-testid="rls-off-line">
						{m.data_api_rls_off_line()}
					</p>
				{/if}
				{#if rls}
					<div role="radiogroup" aria-label={m.data_api_policy()} class="grid gap-2 sm:grid-cols-2">
						{#each POLICIES as option (option)}
							<label
								class={cn(
									'flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring',
									policy === option
										? 'border-accent-line bg-accent-subtle font-medium'
										: 'border-line text-gray-11'
								)}
							>
								<input
									type="radio"
									name="new-table-policy"
									class="sr-only"
									checked={policy === option}
									onchange={() => (policy = option)}
								/>
								{POLICY_LABEL[option]()}
							</label>
						{/each}
					</div>
					<p class="text-sm text-gray-11" data-testid="policy-line" aria-live="polite">
						{POLICY_LINE[policy]()}
					</p>
					{#if askServer}
						<label class="flex items-center gap-2.5 text-sm" data-testid="new-table-server-policy">
							<Checkbox bind:checked={forServer} />
							{m.data_api_policy_server()}
						</label>
					{/if}
				{/if}
			</div>

			<details class="text-[13px]">
				<summary class="cursor-pointer text-gray-11 select-none hover:text-foreground">SQL</summary>
				<pre
					class="mt-2 max-h-48 overflow-auto rounded-md bg-gray-2 px-3 py-2 font-mono text-[12.5px] whitespace-pre-wrap"
					data-testid="new-table-sql">{statements.join('\n')}</pre>
			</details>

			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : m.db_table_create()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
