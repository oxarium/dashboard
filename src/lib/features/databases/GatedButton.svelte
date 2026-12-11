<script lang="ts">
	import { Button, type ButtonSize, type ButtonVariant } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import type { Snippet } from 'svelte';
	import type { Gate } from './permissions';

	/**
	 * A button that stays visible when the action is not allowed, says why on hover and focus,
	 * and does nothing when pressed. (A disabled button cannot be hovered or focused.)
	 */
	let {
		gate,
		variant = 'outline',
		size = 'sm',
		class: className,
		label,
		disabled = false,
		type = 'button',
		onclick,
		children
	}: {
		gate: Gate;
		variant?: ButtonVariant;
		size?: ButtonSize;
		class?: string;
		/** Accessible name for icon-only buttons. */
		label?: string;
		/** Busy (the action is running); unrelated to permission. */
		disabled?: boolean;
		type?: 'button' | 'submit';
		onclick?: () => void;
		children: Snippet;
	} = $props();
</script>

{#if gate.allowed}
	<Button {variant} {size} {type} {disabled} class={className} aria-label={label} {onclick}>
		{@render children()}
	</Button>
{:else}
	<Button
		{variant}
		{size}
		type="button"
		aria-disabled="true"
		aria-label={label ? `${label}. ${gate.reason}` : undefined}
		data-tooltip={gate.reason}
		class={cn('cursor-not-allowed aria-disabled:pointer-events-auto', className)}
		onclick={(event: MouseEvent) => event.preventDefault()}
	>
		{@render children()}
		{#if !label}<span class="sr-only">({gate.reason})</span>{/if}
	</Button>
{/if}
