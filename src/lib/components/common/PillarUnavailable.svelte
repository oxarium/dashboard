<script lang="ts">
	import { metaQuery } from '#lib/features/workspace/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import type { Component } from 'svelte';
	import PageHeader from './PageHeader.svelte';

	/**
	 * A pillar this server does not have yet. One honest line and the server's version: no
	 * placeholder numbers, no feature tour.
	 */
	let {
		name,
		icon: Icon
	}: { name: string; icon: Component<{ class?: string; 'aria-hidden'?: 'true' }> } = $props();

	const meta = createQuery(() => metaQuery());
</script>

<PageHeader title={name} />

<div class="relative grid place-items-center overflow-hidden hollow px-6 py-16 text-center">
	<!-- Faint rings behind the mark: the place is prepared, the thing is not here yet. -->
	<div
		class="pointer-events-none absolute top-1/2 left-1/2 size-[30rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[repeating-radial-gradient(circle,transparent_0,transparent_2.2rem,var(--line)_2.2rem,var(--line)_calc(2.2rem+1px))] [mask-image:radial-gradient(circle,black,transparent_68%)] opacity-70"
		aria-hidden="true"
	></div>
	<div class="relative grid justify-items-center gap-3">
		<span class="flex size-12 items-center justify-center card rounded-2xl text-gray-11">
			<Icon class="size-[22px]" aria-hidden="true" />
		</span>
		<p class="font-medium">{m.pillar_unavailable({ name })}</p>
		{#if meta.data}
			<p class="font-mono text-xs text-gray-11">
				{m.pillar_server_version({ version: meta.data.version })}
			</p>
		{/if}
	</div>
</div>
