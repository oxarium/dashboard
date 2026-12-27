<script lang="ts">
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import AppBackupsView from '#lib/features/apps/AppBackupsView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';

	/** An app has the disks of its compose file, and any other project those of its own services. */
	const shell = useShell();
	const environment = $derived(shell.environments.find((one) => one.kind === 'production'));
</script>

{#if shell.project && environment && shell.has(shell.project.app ? 'apps' : 'compute')}
	{#key shell.project.id}
		<AppBackupsView project={shell.project} environmentId={environment.id} />
	{/key}
{:else}
	<PillarUnavailable name={m.nav_backups()} />
{/if}
