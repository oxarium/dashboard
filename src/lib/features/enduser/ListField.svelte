<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import XIcon from '@lucide/svelte/icons/x';

	/**
	 * A short list of words inside a form (client ids, scopes): each on its own line with a way to
	 * take it out, and a field that adds one on Enter. Nothing is saved before the form is.
	 */
	let {
		id,
		label,
		items = $bindable([]),
		max,
		maxLength = 200,
		placeholder = '',
		error,
		onchange
	}: {
		id: string;
		label: string;
		items?: string[];
		max: number;
		maxLength?: number;
		placeholder?: string;
		error?: string;
		onchange?: () => void;
	} = $props();

	let draft = $state('');
	const full = $derived(items.length >= max);

	function add() {
		const words = draft.trim().split(/\s+/).filter(Boolean);
		if (words.length === 0) return;
		const next = [...items];
		for (const word of words) if (!next.includes(word) && next.length < max) next.push(word);
		items = next;
		draft = '';
		onchange?.();
	}
	function remove(word: string) {
		items = items.filter((item) => item !== word);
		onchange?.();
	}
</script>

<div class="grid gap-1.5">
	<label for={id} class="text-sm font-medium">{label}</label>
	{#if items.length > 0}
		<ul class="grid gap-1" aria-label={label}>
			{#each items as item (item)}
				<li class="flex min-h-8 items-center gap-2 rounded-md bg-gray-2 pr-1 pl-3">
					<span class="min-w-0 flex-1 truncate font-mono text-[13px]">{item}</span>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label={m.list_remove({ item })}
						onclick={() => remove(item)}
					>
						<XIcon aria-hidden="true" />
					</Button>
				</li>
			{/each}
		</ul>
	{/if}
	{#if !full}
		<div class="flex items-center gap-2">
			<Input
				{id}
				bind:value={draft}
				{placeholder}
				maxlength={maxLength}
				autocomplete="off"
				autocapitalize="none"
				spellcheck={false}
				aria-invalid={error ? 'true' : undefined}
				aria-describedby={error ? `${id}-error` : undefined}
				class="min-w-0 flex-1 font-mono text-[13px]"
				onkeydown={(event) => {
					if (event.key !== 'Enter') return;
					event.preventDefault();
					add();
				}}
			/>
			<Button type="button" variant="outline" disabled={!draft.trim()} onclick={add}>
				{m.action_add()}
			</Button>
		</div>
	{/if}
	{#if error}<p id="{id}-error" class="text-[13px] text-danger-text">{error}</p>{/if}
</div>
