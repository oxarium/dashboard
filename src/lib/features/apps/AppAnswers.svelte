<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import type { FormController } from '#lib/components/common/form.svelte.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import Choice from '#lib/features/ledger/Choice.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import type { Snippet } from 'svelte';
	import AnswerField from './AnswerField.svelte';
	import type { AppCheck, AppQuestion } from './api';
	import { PROJECT_NAME_MAX } from './model';

	/**
	 * What an install wants to know: the name (filled in already), whose Postgres, and the app's
	 * questions. What has a default, may stay empty or is made by itself waits closed under "More
	 * settings". In somebody's own file a name without any value is always in sight: nobody but
	 * them knows whether it may stay empty.
	 */
	let {
		name = $bindable(),
		values = $bindable(),
		managed = $bindable(),
		questions,
		check,
		form,
		named = true,
		fresh = named,
		own = false,
		nameError,
		nameMax = PROJECT_NAME_MAX,
		children,
		extra
	}: {
		name: string;
		/** `${NAME}` → what was typed. */
		values: Record<string, string>;
		/** Compose service → whether Oxarium's Postgres stands in for it. Without it nobody is asked. */
		managed?: Record<string, boolean> | undefined;
		questions: readonly AppQuestion[];
		check: AppCheck | undefined;
		form: FormController;
		/** An app that is changed has its name already. */
		named?: boolean;
		/** Nothing of it runs yet. */
		fresh?: boolean;
		/** Somebody's own file. */
		own?: boolean;
		/** What is known to be wrong with the name before it is sent. */
		nameError?: string | undefined;
		nameMax?: number;
		/** Asked for in sight, after the app's own questions. */
		children?: Snippet;
		/** One more of the settings that wait closed. */
		extra?: Snippet;
	} = $props();

	// Only where there is a choice: a Postgres that cannot be shared is a fact, not a question, and
	// an app that runs already keeps the one its data are in.
	const databases = $derived(
		fresh && managed
			? (check?.databases ?? []).filter((one) => one.shared || one.reason === 'chosen')
			: []
	);
	const inSight = (one: AppQuestion) =>
		one.default === null && !one.generated && (own || !one.optional);
	const asked = $derived(questions.filter(inSight));
	const more = $derived([
		...questions.filter((one) => !inSight(one)),
		// A name of the file that has a default: called by its own name, there is no other.
		...(check?.variables ?? []).map((one) => ({
			name: one.name,
			label: one.name,
			type: 'text' as const,
			choices: [] as string[],
			default: one.default,
			optional: true,
			generated: false
		}))
	]);
	/** What an empty field means: its default, one that is made, or nothing at all. */
	const empty = (one: AppQuestion): string | undefined =>
		one.default ??
		(one.generated
			? m.apps_generated()
			: own && one.optional
				? m.apps_may_stay_empty()
				: undefined);
	const uid = $props.id();
</script>

{#snippet question(one: AppQuestion)}
	<AnswerField
		question={one}
		{form}
		empty={empty(one)}
		bind:value={() => values[one.name], (value) => (values[one.name] = value ?? '')}
	/>
{/snippet}

<div class="grid gap-5">
	<FormError message={form.error} calm={form.calm} />
	{#if named}
		<Field id="{uid}-name" label={m.field_name()} error={form.fields.name ?? nameError}>
			{#snippet children(props)}
				<Input
					{...props}
					bind:value={name}
					maxlength={nameMax}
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
				() => ((managed?.[database.service] ?? database.shared) ? 'shared' : 'own'),
				(value) => (managed = { ...managed, [database.service]: value === 'shared' })
			}
		/>
	{/each}
	{@render children?.()}
	{#if more.length > 0 || extra}
		<details class="group border-t border-line pt-4" data-testid="app-more">
			<summary
				class="flex cursor-pointer list-none items-center gap-1.5 rounded-sm text-sm font-medium outline-none select-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
			>
				<ChevronRightIcon
					class="size-4 text-gray-11 transition-transform group-open:rotate-90"
					aria-hidden="true"
				/>
				{m.apps_more_settings()}
				<span class="font-normal text-gray-11 tabular-nums">{more.length + (extra ? 1 : 0)}</span>
			</summary>
			<div class="grid gap-4 pt-4">
				{#each more as one (one.name)}{@render question(one)}{/each}
				{@render extra?.()}
			</div>
		</details>
	{/if}
</div>
