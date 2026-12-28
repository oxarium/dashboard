<script lang="ts">
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { deploySettingsQuery } from '#lib/features/compute/deploys-api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Environment } from '#lib/api/types.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { rotateSecretKey } from './api';

	/** The secret key of an environment's own code: a new one, shown once. */
	let { projectId, environment }: { projectId: string; environment: Environment } = $props();

	const shell = useShell();
	let asking = $state(false);
	let secret = $state<string>();
	let shown = $state(false);
	async function rotate() {
		secret = (await rotateSecretKey(environment.id)).secret_key;
		shown = true;
	}
	$effect(() => {
		// Gone from memory once the dialog closes.
		if (!shown) secret = undefined;
	});
	// Where the project's code may start sandboxes the key can do more than sign people in.
	const deploys = createQuery(() => ({
		...deploySettingsQuery(projectId),
		enabled: shown && shell.has('sandboxes') && shell.has('deploys')
	}));
</script>

<Button variant="outline" size="sm" onclick={() => (asking = true)}>
	{m.enduser_secret_rotate()}
</Button>
<ConfirmDialog
	bind:open={asking}
	tone="default"
	title={m.enduser_secret_rotate_title({ env: environment.name })}
	description={m.enduser_secret_rotate_body()}
	confirmLabel={m.enduser_secret_rotate()}
	onConfirm={rotate}
/>
<Dialog.Root bind:open={shown}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{m.enduser_secret_new()}</Dialog.Title>
			<Dialog.Description>{m.enduser_secret_once()}</Dialog.Description>
		</Dialog.Header>
		{#if secret}<SecretValue value={secret} label={m.enduser_secret_new()} />{/if}
		{#if deploys.data?.sandboxes === 'people_and_app'}
			<p class="text-[13px] text-gray-11">{m.deploys_sandboxes_app_note()}</p>
		{/if}
		<Dialog.Footer>
			<Button onclick={() => (shown = false)}>{m.action_done()}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
