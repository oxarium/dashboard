<script lang="ts">
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import AppBackupsView from '#lib/features/apps/AppBackupsView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';

	/** Only an app from the store, or from a compose file, has disks of its own. */
	const shell = useShell();
	const environment = $derived(shell.environments.find((one) => one.kind === 'production'));
</script>

{#if shell.has('apps') && shell.project?.app && environment}
	{#key shell.project.id}
		<AppBackupsView project={shell.project} environmentId={environment.id} />
	{/key}
{:else}
	<PillarUnavailable name={m.nav_backups()} />
{/if}
