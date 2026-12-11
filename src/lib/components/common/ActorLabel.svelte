<script lang="ts">
	import type { Actor } from '#lib/api/types.js';
	import { m } from '#lib/paraglide/messages.js';
	import BotIcon from '@lucide/svelte/icons/bot';

	let { actor }: { actor: Actor } = $props();
</script>

<span class="inline-flex min-w-0 items-center gap-1.5">
	{#if actor.type === 'token'}
		<BotIcon class="size-3.5 shrink-0 text-gray-11" aria-hidden="true" />
		<span class="truncate">{actor.name}</span>
		<span class="sr-only">({m.actor_token()})</span>
	{:else if actor.type === 'system'}
		<span class="truncate text-gray-11">{m.actor_system()}</span>
	{:else}
		<span class="truncate">{actor.name}</span>
	{/if}
</span>
