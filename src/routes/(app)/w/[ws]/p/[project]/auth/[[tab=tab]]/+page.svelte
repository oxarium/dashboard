<script lang="ts">
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import Icon from '@lucide/svelte/icons/fingerprint-pattern';

	const shell = useShell();
</script>

{#if shell.has('auth')}
	<PillarUnavailable name={m.nav_auth()} icon={Icon} />
{:else}
	<PillarUnavailable name={m.nav_auth()} icon={Icon} />
{/if}
