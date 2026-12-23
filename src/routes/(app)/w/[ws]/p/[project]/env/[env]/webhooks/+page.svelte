<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import WebhooksView from '#lib/features/webhooks/WebhooksView.svelte';
	import { m } from '#lib/paraglide/messages.js';

	// Endpoints belong to the environment and carry every pillar's events (users, payments,
	// ledgers, databases), so they live in the project's settings, beside its variables.
	const shell = useShell();
	const project = $derived(shell.project!);
	const env = $derived(shell.environment);
</script>

<svelte:head><title>{m.webhook_tab()} · {project.name}</title></svelte:head>

{#if !shell.has('auth') && !shell.has('billing')}
	<PillarUnavailable name={m.webhook_tab()} />
{:else}
	<PageHeader title={m.webhook_tab()} />
	{#if env}
		{#key env.id}
			<WebhooksView
				environmentId={env.id}
				environmentName={env.name}
				production={env.kind === 'production'}
				projectId={project.id}
				projectName={project.name}
			/>
		{/key}
	{/if}
{/if}
