<script lang="ts">
	import { notOnServer } from '#lib/api/errors.js';
	import Card from '#lib/components/common/Card.svelte';
	import FieldError from '#lib/components/common/FieldError.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import WaitingForBackend from '#lib/components/common/WaitingForBackend.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import type { Attribute, AttributeValue } from './api';
	import { valueLabel, valueProblemText } from './labels';
	import ValueInput from './ValueInput.svelte';
	import { parseValue, valueText } from './values';

	/**
	 * The attribute values of one account or one person, label above the field. Every value is
	 * checked before it is sent; a broken one is said on its field.
	 */
	let {
		title,
		definitions,
		values,
		mayEdit,
		defineHref,
		onsave
	}: {
		title: string;
		/** The definitions as a query: while they load, fail or are missing, the card says so. */
		definitions: {
			isPending: boolean;
			isError: boolean;
			error: unknown;
			data?: Attribute[];
			refetch: () => unknown;
		};
		values: Record<string, AttributeValue>;
		mayEdit: boolean;
		/** Where attributes are defined, for a card that has none yet. */
		defineHref?: string;
		onsave: (changes: Record<string, AttributeValue>) => Promise<unknown>;
	} = $props();

	// The form holds text; what was typed for one person must not leak to the next.
	let drafts = $state<Record<string, string>>({});
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const stored = (key: string) => valueText(values[key]);
	const draft = (key: string) => drafts[key] ?? stored(key);
	const dirty = $derived(Object.keys(drafts).some((key) => drafts[key] !== stored(key)));

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		const changes: Record<string, AttributeValue> = {};
		for (const attribute of definitions.data ?? []) {
			if (draft(attribute.name) === stored(attribute.name)) continue;
			const parsed = parseValue(attribute, draft(attribute.name));
			if (parsed.ok) changes[attribute.name] = parsed.value;
			else errors[attribute.name] = valueProblemText(parsed.problem, attribute.validation);
		}
		if (!form.setFields(errors)) return;
		await form.run(async () => {
			await onsave(changes);
			drafts = {};
			toast.success(m.enduser_user_saved());
		});
	}
</script>

<Card {title} flush>
	{#if definitions.isPending}
		<div class="grid gap-3 p-5" aria-busy="true">
			<Skeleton class="h-8" /><Skeleton class="h-8" />
		</div>
	{:else if definitions.isError}
		<div class="p-5">
			{#if notOnServer(definitions.error)}
				<WaitingForBackend name={title} />
			{:else}
				<QueryError error={definitions.error} retry={() => definitions.refetch()} />
			{/if}
		</div>
	{:else if !definitions.data || definitions.data.length === 0}
		<div class="flex min-h-11 flex-wrap items-center gap-3 px-5 py-2.5 text-sm text-gray-11">
			<span class="flex-1">{m.enduser_user_no_attributes()}</span>
			{#if mayEdit && defineHref}
				<Button href={defineHref} variant="outline" size="sm">{m.enduser_user_define()}</Button>
			{/if}
		</div>
	{:else}
		<form bind:this={formEl} onsubmit={save} novalidate>
			{#if form.error}
				<div class="px-5 pt-4">
					<FormError message={form.error} calm={form.calm} />
				</div>
			{/if}
			{#each definitions.data as attribute (attribute.id)}
				{@const id = `attribute-${attribute.name}`}
				{@const error = form.fields[attribute.name]}
				<!-- The input enforces the rules; a broken one is said on the field. -->
				<div class="grid gap-1.5 border-t border-line px-5 py-3 first:border-t-0">
					<label for={id} class="font-mono text-[13px] font-medium">{attribute.name}</label>
					{#if mayEdit}
						<ValueInput
							{id}
							{attribute}
							disabled={form.pending}
							aria-invalid={error ? true : undefined}
							aria-describedby={error ? `${id}-error` : undefined}
							onchange={() => form.clear(attribute.name)}
							bind:value={() => draft(attribute.name), (next) => (drafts[attribute.name] = next)}
						/>
						<FieldError id="{id}-error" message={error} />
					{:else}
						<p {id} class="text-sm wrap-anywhere">{valueLabel(values[attribute.name]) || '—'}</p>
					{/if}
				</div>
			{/each}
			{#if mayEdit}
				<div class="flex border-t border-line px-5 py-3">
					<Button type="submit" disabled={!dirty || form.pending}>
						{form.pending ? m.state_saving() : m.action_save()}
					</Button>
				</div>
			{/if}
		</form>
	{/if}
</Card>
