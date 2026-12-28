<script lang="ts" module>
	// It brings the terminal along, which is large: it loads when a sandbox is opened.
	const view = () => import('#lib/features/sandboxes/SandboxView.svelte');
</script>

<script lang="ts">
	import Lazy from '#lib/components/common/Lazy.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();
	const shell = useShell();
	const env = $derived(shell.environments.find((one) => one.id === data.environmentId));
</script>

{#if !shell.has('sandboxes')}
	<PillarUnavailable name={m.sandboxes_title()} />
{:else if env}
	{#key params.sandbox}
		<Lazy load={view}>
			{#snippet children(SandboxView)}
				<SandboxView
					sandboxId={params.sandbox}
					environmentId={env.id}
					environmentName={env.name}
					production={env.kind === 'production'}
				/>
			{/snippet}
		</Lazy>
	{/key}
{/if}
