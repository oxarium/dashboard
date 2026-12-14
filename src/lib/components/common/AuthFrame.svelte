<script lang="ts">
	import type { Snippet } from 'svelte';
	import Logo from '#lib/components/app/Logo.svelte';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Frame for the pages outside the app: sign-in, first setup, an invitation. On top the name,
	 * and beside it whether this server answers (these pages only load when it does; the page
	 * shown when it does not says so in red). Then a title and the form. Nothing else.
	 */
	let {
		title,
		alive = true,
		children,
		footer
	}: { title: string; alive?: boolean; children: Snippet; footer?: Snippet } = $props();
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

<main class="shell flex min-h-dvh flex-col bg-canvas">
	<div class="flex h-12 items-center gap-x-5 px-(--edge)">
		<p class="flex items-center gap-2 font-semibold">
			<Logo />
			{m.app_name()}
		</p>
		<p class="flex items-center gap-2 text-[13px]" role="status">
			<span class={['dot', alive ? 'text-moss' : 'text-red']} aria-hidden="true"></span>
			<span class={alive ? 'text-gray-11' : 'font-medium text-danger-text'}>
				{alive ? m.vital_alive() : m.login_server_down()}
			</span>
		</p>
	</div>
	<div class="flex flex-1 items-center justify-center px-(--edge) pt-10 pb-32">
		<div class="w-full max-w-[22.5rem]">
			<h1 class="mb-7 text-3xl font-semibold">{title}</h1>
			{@render children()}
			{#if footer}
				<div class="mt-5 text-sm text-gray-11">{@render footer()}</div>
			{/if}
		</div>
	</div>
</main>
