<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import type { FormController } from '#lib/components/common/form.svelte.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import Choice from '#lib/features/ledger/Choice.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { readAddress } from './address';
	import type { TypedAddress } from './typed-address.svelte.js';

	/** A repository by its address, and what opens it. An SSH address has a key and nothing else. */
	let { typed, form, id }: { typed: TypedAddress; form: FormController; id: string } = $props();

	const address = $derived(readAddress(typed.url));
	const ssh = $derived(typeof address !== 'string' && address.ssh);
</script>

<Field id="{id}-address" label={m.git_address()} error={form.fields.url}>
	{#snippet children(props)}
		<Input
			{...props}
			bind:value={typed.url}
			placeholder="https://github.com/acme/shop"
			inputmode="url"
			autocomplete="off"
			autocapitalize="none"
			spellcheck={false}
			class="font-mono text-[13px]"
			oninput={() => form.clear('url')}
		/>
	{/snippet}
</Field>
{#if !ssh}
	<Choice
		bind:value={typed.auth}
		name="{id}-access"
		legend={m.git_access()}
		options={[
			{ value: 'none', label: m.git_access_public() },
			{ value: 'key', label: m.git_access_key() },
			{ value: 'token', label: m.git_access_token() }
		]}
	/>
	{#if typed.auth === 'token'}
		<div class="grid gap-4 sm:grid-cols-2">
			<Field id="{id}-token" label={m.git_token()} error={form.fields.token}>
				{#snippet children(props)}
					<PasswordInput
						{...props}
						bind:value={typed.token}
						autocomplete="new-password"
						placeholder={typed.stored ? '••••••••••••' : undefined}
						oninput={() => form.clear('token')}
					/>
				{/snippet}
			</Field>
			<Field id="{id}-user" label={m.git_username()} error={form.fields.username}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={typed.username}
						placeholder="git"
						maxlength={255}
						autocomplete="off"
						autocapitalize="none"
						spellcheck={false}
						class="font-mono text-[13px]"
						oninput={() => form.clear('username')}
					/>
				{/snippet}
			</Field>
		</div>
	{/if}
{/if}
