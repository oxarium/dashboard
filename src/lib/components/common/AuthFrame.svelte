<script lang="ts">
	import type { Snippet } from 'svelte';
	import Logo from '#lib/components/app/Logo.svelte';

	/** Frame for signed-out pages: brand mark, a title, the form. Nothing else. */
	let { title, children, footer }: { title: string; children: Snippet; footer?: Snippet } =
		$props();
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

<main class="flex min-h-dvh flex-col items-center justify-center bg-chrome px-4 py-12">
	<div class="w-full max-w-[360px]">
		<div class="mb-6 flex justify-center"><Logo size={28} /></div>
		<section class="rounded-xl border bg-surface p-6">
			<h1 class="mb-5 text-lg font-semibold tracking-tight">{title}</h1>
			{@render children()}
		</section>
		{#if footer}
			<div class="mt-4 text-center text-sm text-gray-11">{@render footer()}</div>
		{/if}
	</div>
</main>
