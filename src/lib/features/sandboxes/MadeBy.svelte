<script lang="ts">
	import type { Actor } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { Sandbox } from './api';

	/** Who made it: a person, a token, or the project's own code with its secret key. */
	let { sandbox }: { sandbox: Sandbox } = $props();
	const by = $derived(sandbox.created_by);
</script>

{#if by.type === 'app'}
	<span class="truncate">{m.sandbox_by_app()}</span>
{:else}
	<ActorLabel actor={{ type: by.type, id: by.id, name: by.name } satisfies Actor} />
{/if}
