<script lang="ts" module>
	import { variants } from '../variants.js';
	import { cn, type WithElementRef } from '#lib/utils.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	const variantClasses = {
		default:
			'sheen border-accent-10 bg-primary text-primary-foreground shadow-[var(--elev-xs),var(--edge-accent)] hover:bg-accent-10 dark:border-accent-9',
		outline:
			'border-line-strong bg-card text-foreground shadow-xs hover:border-gray-7 hover:bg-gray-2 aria-expanded:bg-gray-3',
		secondary: 'bg-gray-3 text-foreground hover:bg-gray-4 aria-expanded:bg-gray-4',
		ghost: 'text-foreground hover:bg-gray-3 aria-expanded:bg-gray-3',
		destructive:
			'border-line-strong bg-card text-danger-text shadow-xs hover:border-danger/40 hover:bg-danger-subtle focus-visible:ring-destructive/30',
		'destructive-solid':
			'sheen border-danger bg-danger text-white shadow-[var(--elev-xs),var(--edge-accent)] hover:bg-danger/90 focus-visible:ring-destructive/40',
		link: 'h-auto! px-0! text-accent-text underline-offset-4 hover:underline'
	};

	const sizeClasses = {
		default: 'h-8 gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
		xs: "h-6 gap-1 rounded-md px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
		sm: "h-7 gap-1 rounded-md px-2.5 text-[13px] [&_svg:not([class*='size-'])]:size-3.5",
		lg: 'h-9 gap-1.5 px-3.5',
		icon: 'size-8',
		'icon-xs': "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
		'icon-sm': 'size-7 rounded-md',
		'icon-lg': 'size-9'
	};

	export type ButtonVariant = keyof typeof variantClasses;
	export type ButtonSize = keyof typeof sizeClasses;

	export const buttonVariants = variants({
		base: "focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 aria-invalid:border-destructive rounded-lg border border-transparent bg-clip-padding text-sm font-medium focus-visible:ring-3 aria-invalid:ring-3 [&_svg:not([class*='size-'])]:size-4 group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-[color,background-color,border-color,box-shadow,transform] duration-150 outline-none select-none active:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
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
