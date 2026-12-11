<script lang="ts">
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import type { HTMLInputAttributes } from 'svelte/elements';

	let {
		value = $bindable(''),
		autocomplete,
		...rest
	}: Omit<HTMLInputAttributes, 'type' | 'value' | 'files'> & {
		value?: string;
		autocomplete: 'current-password' | 'new-password';
	} = $props();

	let visible = $state(false);
</script>

<div class="relative">
	<Input
		{...rest}
		bind:value
		type={visible ? 'text' : 'password'}
		{autocomplete}
		autocapitalize="off"
		spellcheck={false}
		class="pr-9"
	/>
	<button
		type="button"
		class="absolute inset-y-0 right-0 flex w-8 items-center justify-center rounded-r-lg text-gray-11 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
		aria-label={visible ? m.password_hide() : m.password_show()}
		aria-pressed={visible}
		onclick={() => (visible = !visible)}
	>
		{#if visible}
			<EyeOffIcon class="size-4" aria-hidden="true" />
		{:else}
			<EyeIcon class="size-4" aria-hidden="true" />
		{/if}
	</button>
</div>
