<script lang="ts">
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Attribute } from './api';

	/**
	 * The control for one attribute value, by type. `value` is what `parseValue` reads: text,
	 * `true`/`false`, a `YYYY-MM-DD` date, JSON; empty = not set.
	 */
	let {
		attribute,
		value = $bindable(''),
		id,
		labelledby,
		disabled = false,
		unset = m.enduser_value_unset(),
		placeholder,
		onchange,
		...rest
	}: {
		attribute: Pick<Attribute, 'type' | 'validation'>;
		value?: string;
		id: string;
		/** Id of the visible label, when it is not a `<label for>`. */
		labelledby?: string | undefined;
		disabled?: boolean;
		/** What the empty choice is called. */
		unset?: string;
		placeholder?: string | undefined;
		onchange?: () => void;
		'aria-describedby'?: string | undefined;
		'aria-invalid'?: true | undefined;
	} = $props();

	const choices = $derived(
		attribute.type === 'boolean'
			? [
					{ value: 'true', label: m.enduser_value_yes() },
					{ value: 'false', label: m.enduser_value_no() }
				]
			: (attribute.validation.options ?? []).map((option) => ({ value: option, label: option }))
	);
	const chosen = $derived(choices.find((choice) => choice.value === value));
	const set = (next: string) => {
		value = next;
		onchange?.();
	};
</script>

{#if attribute.type === 'enum' || attribute.type === 'boolean'}
	<Select.Root type="single" {value} {disabled} onValueChange={set}>
		<Select.Trigger {id} class="w-full" aria-labelledby={labelledby} {...rest}>
			{#if chosen}
				{chosen.label}
			{:else}
				<span class="text-gray-11">{unset}</span>
			{/if}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="" label={unset}>
				<span class="text-gray-11">{unset}</span>
			</Select.Item>
			{#each choices as choice (choice.value)}
				<Select.Item value={choice.value} label={choice.label}>{choice.label}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
{:else if attribute.type === 'json'}
	<Textarea
		{id}
		bind:value
		{disabled}
		rows={2}
		maxlength={8000}
		spellcheck={false}
		autocapitalize="none"
		class="font-mono text-[13px]"
		aria-labelledby={labelledby}
		oninput={onchange}
		{...rest}
	/>
{:else}
	<Input
		{id}
		bind:value
		{disabled}
		type={attribute.type === 'date' ? 'date' : 'text'}
		inputmode={attribute.type === 'number' ? 'decimal' : undefined}
		maxlength={attribute.type === 'string' ? (attribute.validation.max_length ?? 2000) : 40}
		autocomplete="off"
		class={attribute.type === 'number' ? 'tabular-nums' : ''}
		{placeholder}
		aria-labelledby={labelledby}
		oninput={onchange}
		{...rest}
	/>
{/if}
