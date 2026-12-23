<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import XIcon from '@lucide/svelte/icons/x';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn, type WithoutChildrenOrChild } from '#lib/utils.js';
	import DialogOverlay from './dialog-overlay.svelte';
	import DialogPortal from './dialog-portal.svelte';
	import type { Snippet } from 'svelte';
	import type { ComponentProps } from 'svelte';

	let {
		ref = $bindable(null),
		class: className,
		portalProps,
		children,
		showCloseButton = true,
		above = false,
		...restProps
	}: WithoutChildrenOrChild<DialogPrimitive.ContentProps> & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof DialogPortal>>;
		children: Snippet;
		showCloseButton?: boolean;
		/** Opens over another dialog that stays open (a confirmation asked from inside a form). */
		above?: boolean;
	} = $props();
</script>

<DialogPortal {...portalProps}>
	<DialogOverlay class={above ? 'z-[60]' : undefined} />
	<DialogPrimitive.Content
		bind:ref
		data-slot="dialog-content"
		class={cn(
			'fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh_-_2rem)] w-full max-w-[calc(100%_-_2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-2xl overlay p-5 text-sm text-popover-foreground shadow-xl duration-150 outline-none sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
			above && 'z-[60]',
			// The close button's wrapper is an empty first row; a grid gap after it stays (a track
			// is never shorter than nothing), so the first child takes the gap back.
			showCloseButton && '[&>:first-child]:-mt-4',
			className
		)}
		{...restProps}
	>
		{@render children?.()}
		<!-- A dialog taller than the window scrolls in its middle only: the close button, the title
		     and the footer stand still where they are (each sticks at its own resting place). The
		     close button stays last in the DOM, so opening focuses the dialog's first field; only
		     its wrapper is shown first. -->
		{#if showCloseButton}
			<div class="sticky top-0 z-20 order-first h-0">
				<DialogPrimitive.Close data-slot="dialog-close">
					{#snippet child({ props })}
						<Button variant="ghost" class="absolute -top-3 -right-3" size="icon-sm" {...props}>
							<XIcon />
							<span class="sr-only">{m.action_close()}</span>
						</Button>
					{/snippet}
				</DialogPrimitive.Close>
			</div>
		{/if}
	</DialogPrimitive.Content>
</DialogPortal>
