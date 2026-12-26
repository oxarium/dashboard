<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import type { FormController } from '#lib/components/common/form.svelte.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import Choice from '#lib/features/ledger/Choice.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import type { AppCheck, AppQuestion } from './api';
	import { PROJECT_NAME_MAX } from './model';

	/**
	 * What an install wants to know: the project's name (filled in already), whose Postgres, and
	 * the app's questions. What has a default waits closed under "More settings".
	 */
	let {
		name = $bindable(),
		values = $bindable(),
		managed = $bindable(),
		questions,
		check,
		form,
		named = true
	}: {
		name: string;
		/** `${NAME}` → what was typed. */
		values: Record<string, string>;
		/** Compose service → whether Oxarium's Postgres stands in for it. */
		managed: Record<string, boolean>;
		questions: readonly AppQuestion[];
		check: AppCheck | undefined;
		form: FormController;
		/** An app that is changed has its name already. */
		named?: boolean;
	} = $props();

	// Only where there is a choice: a Postgres that cannot be shared is a fact, not a question, and
	// an app that runs already keeps the one its data are in.
	const databases = $derived(
		named ? (check?.databases ?? []).filter((one) => one.shared || one.reason === 'chosen') : []
	);
	const asked = $derived(questions.filter((one) => !one.optional && one.default === null));
	const more = $derived([
		...questions
			.filter((one) => one.optional || one.default !== null)
			.map((one) => ({ ...one, known: true })),
		// A name of the file that has a default: called by its own name, there is no other.
		...(check?.variables ?? []).map((one) => ({
			name: one.name,
			label: one.name,
			type: 'text' as const,
			choices: [] as string[],
			default: one.default,
			optional: true,
			known: false
		}))
	]);
	const uid = $props.id();
</script>

{#snippet question(one: AppQuestion)}
	{@const field = `values.${one.name}`}
	<Field id="{uid}-{one.name}" label={one.label} error={form.fields[field]}>
		{#snippet children(props)}
			{#if one.type === 'choice'}
				<Select.Root
					type="single"
					value={values[one.name] ?? one.default ?? ''}
					onValueChange={(value) => {
						values[one.name] = value;
						form.clear(field);
					}}
				>
					<Select.Trigger {...props} class="w-full">
						{values[one.name] ?? one.default ?? m.apps_choose()}
					</Select.Trigger>
					<Select.Content>
						{#each one.choices as choice (choice)}
							<Select.Item value={choice} label={choice}>{choice}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			{:else if one.type === 'secret'}
				<PasswordInput
					{...props}
					autocomplete="new-password"
					bind:value={() => values[one.name] ?? '', (value) => (values[one.name] = value)}
					oninput={() => form.clear(field)}
				/>
			{:else}
				<Input
					{...props}
					type={one.type === 'email' ? 'email' : one.type === 'url' ? 'url' : 'text'}
					inputmode={one.type === 'number' ? 'numeric' : undefined}
					autocomplete="off"
					autocapitalize="off"
					spellcheck={false}
					placeholder={one.default ?? undefined}
					bind:value={() => values[one.name] ?? '', (value) => (values[one.name] = value)}
					oninput={() => form.clear(field)}
				/>
			{/if}
		{/snippet}
	</Field>
{/snippet}

<div class="grid gap-5">
	<FormError message={form.error} calm={form.calm} />
	{#if named}
		<Field id="{uid}-name" label={m.field_name()} error={form.fields.name}>
			{#snippet children(props)}
				<Input
					{...props}
					bind:value={name}
					maxlength={PROJECT_NAME_MAX}
					autocomplete="off"
					oninput={() => form.clear('name')}
				/>
			{/snippet}
		</Field>
	{/if}
	{#each asked as one (one.name)}{@render question(one)}{/each}
	{#each databases as database (database.service)}
		<Choice
			name="{uid}-{database.service}"
			legend={databases.length > 1
				? `${m.apps_database()} (${database.service})`
				: m.apps_database()}
			options={[
				{ value: 'shared', label: m.apps_db_shared() },
				{ value: 'own', label: m.apps_db_own() }
			]}
			bind:value={
				() => ((managed[database.service] ?? database.shared) ? 'shared' : 'own'),
				(value) => (managed[database.service] = value === 'shared')
			}
		/>
	{/each}
	{#if more.length > 0}
		<details class="group border-t border-line pt-4" data-testid="app-more">
			<summary
				class="flex cursor-pointer list-none items-center gap-1.5 rounded-sm text-sm font-medium outline-none select-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
			>
				<ChevronRightIcon
					class="size-4 text-gray-11 transition-transform group-open:rotate-90"
					aria-hidden="true"
				/>
				{m.apps_more_settings()}
				<span class="font-normal text-gray-11 tabular-nums">{more.length}</span>
			</summary>
			<div class="grid gap-4 pt-4">
				{#each more as one (one.name)}{@render question(one)}{/each}
			</div>
		</details>
	{/if}
</div>
