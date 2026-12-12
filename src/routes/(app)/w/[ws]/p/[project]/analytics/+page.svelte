<script lang="ts">
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import Icon from '@lucide/svelte/icons/chart-no-axes-column';

	const shell = useShell();
</script>

{#if shell.has('analytics')}
	<PillarUnavailable name={m.nav_analytics()} icon={Icon} />
{:else}
	<PillarUnavailable name={m.nav_analytics()} icon={Icon} />
{/if}
