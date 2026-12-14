<script lang="ts">
	import { metaQuery } from '#lib/features/workspace/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import EmptyState from './EmptyState.svelte';
	import PageHeader from './PageHeader.svelte';

	/**
	 * A pillar this server does not have yet. One honest line and the server's version: no
	 * placeholder numbers, no feature tour.
	 */
	let { name }: { name: string } = $props();

	const meta = createQuery(() => metaQuery());
</script>

<PageHeader title={name} />
<EmptyState title={m.pillar_unavailable({ name })}>
	{#snippet action()}
		{#if meta.data}
			<p class="font-mono text-xs text-gray-11">
				{m.pillar_server_version({ version: meta.data.version })}
			</p>
		{/if}
	{/snippet}
</EmptyState>
