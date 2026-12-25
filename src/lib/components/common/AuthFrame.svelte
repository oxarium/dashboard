<script lang="ts">
	import type { Snippet } from 'svelte';
	import Logo from '#lib/components/app/Logo.svelte';
	import PageArt from '#lib/components/app/PageArt.svelte';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Frame for the pages outside the app: sign-in, first setup, an invitation, a page that could
	 * not open. The name on top, then one card on the paper with a title and the form, and the
	 * print every page ends in. Nothing else.
	 */
	let { title, children, footer }: { title: string; children: Snippet; footer?: Snippet } =
		$props();

	// A whole sentence (what went wrong) is set smaller than a page's name.
	const sentence = $derived(title.length > 32);
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

<!-- `isolate`: the print lies behind the content, not behind the paper. -->
<main class="shell isolate flex min-h-dvh flex-col paper">
	<header class="flex h-12 items-center gap-2 px-(--edge) font-semibold">
		<Logo />{m.app_name()}
	</header>
	<div class="flex flex-1 items-center justify-center px-(--edge) pt-6 pb-10">
		<div data-card class="w-full max-w-[26rem] card px-6 py-7 sm:px-8 sm:py-8">
			<h1
				class={[
					'mb-6 font-display tracking-[-0.02em] text-balance',
					sentence ? 'text-2xl leading-8' : 'text-[2rem] leading-10'
				]}
			>
				{title}
			</h1>
			{@render children()}
			{#if footer}
				<div class="mt-5 text-sm text-gray-11">{@render footer()}</div>
			{/if}
		</div>
	</div>
	<PageArt />
</main>
