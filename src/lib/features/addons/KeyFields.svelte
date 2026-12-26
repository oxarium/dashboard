<script lang="ts">
	import FieldError from '#lib/components/common/FieldError.svelte';
	import type { FormController } from '#lib/components/common/form.svelte.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { onMount } from 'svelte';
	import type { AddonVariable } from './api';

	/**
	 * What the project's variables are called, one field for each that it gives, with its value
	 * under it: a Laravel app wants `DB_HOST` where the catalogue says `MYSQL_HOST`.
	 */
	let {
		gives,
		keys = $bindable(),
		form,
		seen = {},
		hideLegend = false,
		focus = false
	}: {
		gives: readonly AddonVariable[];
		/** Name in the catalogue → what somebody typed; without an entry it is what it is. */
		keys: Record<string, string>;
		form: FormController;
		/** What is known to be wrong before it is sent, as `variables.<NAME>`. */
		seen?: Readonly<Record<string, string>>;
		hideLegend?: boolean;
		/** Somebody asked for them just now: the first one is where they go on. */
		focus?: boolean;
	} = $props();

	const uid = $props.id();
	let fields = $state<HTMLFieldSetElement>();
	onMount(() => {
		if (focus) fields?.querySelector('input')?.focus();
	});
</script>

<fieldset bind:this={fields} class="grid gap-3">
	<legend class={hideLegend ? 'sr-only' : 'mb-1.5 text-sm font-medium'}>{m.nav_variables()}</legend>
	{#each gives as one, i (one.name)}
		{@const field = `variables.${one.name}`}
		{@const error = form.fields[field] ?? seen[field]}
		<div class="grid gap-1">
			<Input
				class="font-mono"
				autocomplete="off"
				autocapitalize="off"
				spellcheck={false}
				aria-label={one.name}
				aria-invalid={error ? true : undefined}
				aria-describedby={error ? `${uid}-${i}-error` : `${uid}-${i}`}
				bind:value={
					() => keys[one.name] ?? one.key,
					(value) => {
						keys[one.name] = value;
						form.clear(field);
					}
				}
			/>
			<p id="{uid}-{i}" class="truncate font-mono text-xs text-gray-11">{one.text}</p>
			<FieldError id="{uid}-{i}-error" message={error} />
		</div>
	{/each}
</fieldset>
