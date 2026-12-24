<script lang="ts">
	import EmptyGuide from '#lib/components/common/EmptyGuide.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { STORAGE_COMMAND } from './settings';

	/**
	 * What a server without storage (no bucket, chosen at the install) does not have: one calm
	 * sentence, the command that sets the bucket, and for an operator the form for its values.
	 * Not a failure: no colour of trouble.
	 */
	let { what, onsetup }: { what: 'backups' | 'logs' | 'builds'; onsetup?: () => void } = $props();
	const shell = useShell();
	const SAID = {
		backups: { title: m.storage_off_backups, icon: 'database' },
		logs: { title: m.storage_off_logs, icon: 'scroll-text' },
		builds: { title: m.storage_off_builds, icon: 'container' }
	} as const;
</script>

<EmptyGuide
	icon={SAID[what].icon}
	title={SAID[what].title()}
	code={STORAGE_COMMAND}
	codeLabel={m.storage_off_copy()}
>
	{#snippet action()}
		{#if onsetup}
			<Button variant="outline" size="sm" onclick={onsetup}>{m.backup_set_storage()}</Button>
		{:else if shell.operator}
			<Button variant="outline" size="sm" href={to.serversInstallation()}>
				{m.backup_set_storage()}
			</Button>
		{/if}
	{/snippet}
</EmptyGuide>
