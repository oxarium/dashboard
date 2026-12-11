<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import AuditLog from '#lib/features/audit/AuditLog.svelte';
	import { m } from '#lib/paraglide/messages.js';
</script>

<PageHeader title={m.nav_audit()} />

<AuditLog scope={{ kind: 'instance' }} />
