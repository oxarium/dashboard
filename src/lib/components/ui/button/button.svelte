<script lang="ts" module>
	import { variants } from '../variants.js';
	import { cn, type WithElementRef } from '#lib/utils.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	const variantClasses = {
		default:
			'bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.16),var(--elev-xs)] hover:bg-accent-10',
		outline:
			'border-line-strong bg-card text-foreground shadow-(--elev-xs) hover:border-gray-8 hover:bg-gray-2 aria-expanded:bg-gray-3',
		secondary: 'bg-gray-3 text-foreground hover:bg-gray-4 aria-expanded:bg-gray-4',
		ghost: 'text-foreground hover:bg-gray-3 aria-expanded:bg-gray-3',
		destructive:
			'border-line-strong bg-card text-danger-text hover:border-danger/40 hover:bg-danger-subtle focus-visible:ring-destructive',
		'destructive-solid': 'bg-danger text-white hover:bg-danger/90 focus-visible:ring-destructive',
		link: 'h-auto! px-0! text-accent-text underline-offset-4 hover:underline'
	};

	const sizeClasses = {
		default: 'h-8 gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
		xs: "h-6 gap-1 px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
		sm: "h-7 gap-1 px-2.5 text-[13px] [&_svg:not([class*='size-'])]:size-3.5",
		lg: 'h-9 gap-1.5 px-3.5',
		icon: 'size-8',
		'icon-xs': "size-6 [&_svg:not([class*='size-'])]:size-3",
		'icon-sm': 'size-7',
		'icon-lg': 'size-9'
	};

	export type ButtonVariant = keyof typeof variantClasses;
	export type ButtonSize = keyof typeof sizeClasses;

	export const buttonVariants = variants({
		base: "focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-invalid:ring-destructive/20 aria-invalid:border-destructive rounded-md border border-transparent bg-clip-padding text-sm font-medium focus-visible:ring-2 aria-invalid:ring-3 [&_svg:not([class*='size-'])]:size-4 group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-[color,background-color,border-color] duration-150 outline-none select-none disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
		variants: { variant: variantClasses, size: sizeClasses },
		defaultVariants: { variant: 'default', size: 'default' }
	});

	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<HTMLAnchorAttributes> & {
			variant?: ButtonVariant;
			size?: ButtonSize;
		};
</script>

<script lang="ts">
	let {
		class: className,
		variant = 'default',
		size = 'default',
		ref = $bindable(null),
		href = undefined,
		type = 'button',
		disabled,
		children,
		...restProps
	}: ButtonProps = $props();
</script>

{#if href}
	<a
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		href={disabled ? undefined : href}
		aria-disabled={disabled}
		role={disabled ? 'link' : undefined}
		tabindex={disabled ? -1 : undefined}
		{...restProps}
	>
		{@render children?.()}
	</a>
{:else}
	<button
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		{type}
		{disabled}
		{...restProps}
	>
		{@render children?.()}
	</button>
{/if}
