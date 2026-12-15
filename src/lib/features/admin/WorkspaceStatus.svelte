<script lang="ts">
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { AdminWorkspaceStatus } from './api.js';

	/** A workspace's prepaid state, in its colour and with its word. */
	let { status }: { status: AdminWorkspaceStatus } = $props();

	const STATES: Record<AdminWorkspaceStatus, ['ok' | 'waiting' | 'broken', () => string]> = {
		active: ['ok', m.admin_state_active],
		pending_payment: ['waiting', m.admin_ws_pending_payment],
		grace: ['waiting', m.admin_ws_grace],
		suspended: ['broken', m.admin_state_suspended],
		pending_deletion: ['broken', m.admin_ws_pending_deletion]
	};
	const [tone, label] = $derived(STATES[status]);
</script>

<StatePill {tone}>{label()}</StatePill>
