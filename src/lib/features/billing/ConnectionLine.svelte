<script lang="ts">
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { Connection } from './api';
	import { PROVIDER } from './labels';

	/** The provider in effect, in one line: who, live or test, and whether it works. */
	let { connection }: { connection: Connection } = $props();
</script>

<span class="font-medium">{PROVIDER[connection.provider]()}</span>
{#if connection.mode === 'test'}
	<span class="text-[13px] text-gray-11">{m.billing_mode_test()}</span>
{/if}
<StatusBadge
	class="ml-auto"
	view={connection.status === 'connected'
		? { tone: 'success', label: m.billing_connection_ok() }
		: connection.status === 'disabled'
			? { tone: 'idle', label: m.billing_connection_disabled() }
			: { tone: 'danger', label: m.billing_connection_error() }}
/>
