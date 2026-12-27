<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import type { FormController } from '#lib/components/common/form.svelte.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { AppQuestion } from './api';

	/** One question of an app. What it is without an answer stands in the empty field. */
	let {
		question: one,
		value = $bindable(),
		form,
		empty
	}: {
		question: AppQuestion;
		value: string | undefined;
		form: FormController;
		/** What an empty field means. */
		empty?: string | undefined;
	} = $props();

	const uid = $props.id();
	const field = $derived(`values.${one.name}`);
	const clear = () => form.clear(field);
</script>

<Field id={uid} label={one.label} error={form.fields[field]}>
	{#snippet children(props)}
		{#if one.type === 'choice'}
			<Select.Root
				type="single"
				value={value ?? one.default ?? ''}
				onValueChange={(next) => {
					value = next;
					clear();
				}}
			>
				<Select.Trigger {...props} class="w-full">
					{value ?? one.default ?? m.apps_choose()}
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
				placeholder={empty}
				bind:value={() => value ?? '', (next) => (value = next)}
				oninput={clear}
			/>
		{:else}
			<Input
				{...props}
				type={one.type === 'email' ? 'email' : one.type === 'url' ? 'url' : 'text'}
				inputmode={one.type === 'number' ? 'numeric' : undefined}
				autocomplete="off"
				autocapitalize="off"
				spellcheck={false}
				placeholder={empty}
				bind:value={() => value ?? '', (next) => (value = next)}
				oninput={clear}
			/>
		{/if}
	{/snippet}
</Field>
