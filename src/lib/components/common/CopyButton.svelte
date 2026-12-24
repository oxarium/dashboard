<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';

	let {
		value,
		label = m.action_copy(),
		name,
		variant = 'outline',
		size = 'sm'
	}: {
		value: string;
		label?: string;
		/** What it is called for a screen reader, where the text on it says too little. */
		name?: string;
		variant?: 'outline' | 'ghost' | 'default';
		size?: 'sm' | 'default' | 'icon-sm';
	} = $props();

	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function copy() {
		try {
			await navigator.clipboard.writeText(value);
			copied = true;
			clearTimeout(timer);
			timer = setTimeout(() => (copied = false), 2000);
		} catch {
			copied = false;
		}
	}
</script>

<Button
	type="button"
	{variant}
	{size}
	onclick={copy}
	aria-label={size === 'icon-sm' ? label : name}
>
	{#if copied}
		<CheckIcon class="text-success-text" aria-hidden="true" />
	{:else}
		<CopyIcon aria-hidden="true" />
	{/if}
	{#if size !== 'icon-sm'}
		<span>{copied ? m.action_copied() : label}</span>
	{/if}
</Button>
<span class="sr-only" aria-live="polite">{copied ? m.action_copied() : ''}</span>
