<script lang="ts">
	import { Label } from '#lib/components/ui/label/index.js';
	import type { Snippet } from 'svelte';
	import FieldError from './FieldError.svelte';

	type ControlProps = {
		id: string;
		'aria-describedby': string | undefined;
		'aria-invalid': true | undefined;
	};

	/** Label + control + one line of feedback. Hints only where a real mistake is likely. */
	let {
		id,
		label,
		error,
		hint,
		class: className = '',
		children
	}: {
		id: string;
		label: string;
		error?: string | undefined;
		hint?: string | undefined;
		class?: string;
		children: Snippet<[ControlProps]>;
	} = $props();

	const describedBy = $derived(error ? `${id}-error` : hint ? `${id}-hint` : undefined);
</script>

<div class="grid gap-1.5 {className}">
	<Label for={id}>{label}</Label>
	{@render children({
		id,
		'aria-describedby': describedBy,
		'aria-invalid': error ? true : undefined
	})}
	{#if hint && !error}
		<p id="{id}-hint" class="text-sm text-gray-11">{hint}</p>
	{/if}
	<FieldError id="{id}-error" message={error} />
</div>
