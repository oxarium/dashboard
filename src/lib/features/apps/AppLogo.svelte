<script lang="ts">
	import Monogram from '#lib/components/common/Monogram.svelte';
	import { cn } from '#lib/utils.js';
	import { logoSrc } from './api';

	/**
	 * An app's logo on a white tile, by day and by night: the makers draw them for a light ground.
	 * Decorative, the name stands beside it. Without a logo (an own file, or one that does not
	 * load) the name's first letter.
	 */
	let {
		name,
		src,
		seed,
		class: className = 'size-10 p-1.5'
	}: {
		name: string;
		src: string | null;
		seed?: string;
		/** The tile's size and the white around the logo. */
		class?: string;
	} = $props();

	let broken = $state<string | null>(null);
</script>

{#if src && broken !== src}
	<span
		class={cn(
			'inline-flex shrink-0 items-center justify-center rounded-md border border-line bg-white',
			className
		)}
		aria-hidden="true"
	>
		<img
			src={logoSrc(src)}
			alt=""
			class="size-full object-contain"
			loading="lazy"
			decoding="async"
			onerror={() => (broken = src)}
		/>
	</span>
{:else}
	<Monogram {name} {...seed ? { seed } : {}} class={cn('text-base', className, 'p-0')} />
{/if}
