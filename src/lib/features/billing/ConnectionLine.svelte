<script lang="ts">
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { Connection } from './api';
	import { PROVIDER } from './labels';

	/** The provider in effect, in one line: who, live or test, whose setting, and whether it works. */
	let { connection, scope = true }: { connection: Connection; scope?: boolean } = $props();
</script>

<span class="font-medium">{PROVIDER[connection.provider]()}</span>
{#if connection.mode === 'test'}
	<span
		class="rounded-md bg-warning-subtle px-1.5 py-0.5 text-[11px] font-medium text-warning-text ring-1 ring-warning-line"
	>
		{m.billing_mode_test()}
	</span>
{/if}
{#if scope}
	<span class="text-[13px] text-gray-11">
		{connection.scope === 'workspace' ? m.billing_from_workspace() : m.billing_from_project()}
	</span>
{/if}
<StatusBadge
	class="ml-auto"
	view={connection.status === 'connected'
		? { tone: 'success', label: m.billing_connection_ok() }
		: connection.status === 'disabled'
			? { tone: 'idle', label: m.billing_connection_disabled() }
			: { tone: 'danger', label: m.billing_connection_error() }}
/>
