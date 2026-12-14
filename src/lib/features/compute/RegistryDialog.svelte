<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import {
		deployKeys,
		registryHost,
		setRegistryCredential,
		type RegistryCredential
	} from './deploys-api';

	/** Store the sign-in a deploy pulls a private image with. `replacing` fixes the registry. */
	let {
		open = $bindable(false),
		projectId,
		replacing
	}: { open?: boolean; projectId: string; replacing: RegistryCredential | null } = $props();

	let host = $state('');
	let username = $state('');
	let password = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (open) {
			host = replacing?.host ?? '';
			username = replacing?.username ?? '';
		} else {
			// Never keep a secret in memory after the dialog closes.
			password = '';
		}
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const name = replacing?.host ?? registryHost(host);
		const user = username.trim();
		const errors: Record<string, string> = {};
		if (!host.trim()) errors.host = m.field_required();
		else if (!name) errors.host = m.registries_host_invalid();
		if (!user) errors.username = m.field_required();
		if (!password) errors.password = m.field_required();
		if (!form.setFields(errors) || !name) return;
		await form.run(async () => {
			await setRegistryCredential(projectId, name, user, password);
			await queryClient.invalidateQueries({ queryKey: deployKeys.registries(projectId) });
			toast.success(m.registries_saved({ host: name }));
			open = false;
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-sm">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>
					{replacing ? m.registries_replace_title({ host: replacing.host }) : m.registries_add()}
				</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#if !replacing}
				<Field id="registry-host" label={m.registries_host()} error={form.fields.host}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={host}
							placeholder="ghcr.io"
							maxlength={300}
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							inputmode="url"
							class="font-mono text-[13px]"
							oninput={() => form.clear('host')}
						/>
					{/snippet}
				</Field>
			{/if}
			<Field id="registry-username" label={m.registries_username()} error={form.fields.username}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={username}
						maxlength={256}
						autocomplete="off"
						autocapitalize="none"
						spellcheck={false}
						oninput={() => form.clear('username')}
					/>
				{/snippet}
			</Field>
			<Field id="registry-password" label={m.registries_password()} error={form.fields.password}>
				{#snippet children(props)}
					<PasswordInput
						{...props}
						bind:value={password}
						maxlength={8192}
						autocomplete="new-password"
						spellcheck={false}
						class="font-mono text-[13px]"
						oninput={() => form.clear('password')}
					/>
				{/snippet}
			</Field>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_saving() : m.action_save()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
