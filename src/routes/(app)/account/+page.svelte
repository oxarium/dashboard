<script lang="ts">
	import { hasCode } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { MeResponse } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { deleteAccount, updateProfile } from '#lib/features/account/api.js';
	import { signOut } from '#lib/features/auth/session.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';

	const shell = useShell();
	let name = $state(shell.account.name);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const dirty = $derived(name.trim() !== shell.account.name);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!form.setFields(name.trim() ? {} : { name: m.field_required() })) return;
		await form.run(async () => {
			const account = await updateProfile(name.trim());
			queryClient.setQueryData<MeResponse>(keys.me, (me) => (me ? { ...me, account } : me));
			name = account.name;
			toast.success(m.settings_saved());
		});
	}

	let deleting = $state(false);

	async function remove(typed: string) {
		await deleteAccount(typed);
		toast.success(m.account_deleted());
		await signOut();
	}
</script>

<PageHeader title={m.nav_profile()} />

<div class="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
	<Card title={m.nav_profile()}>
		<form bind:this={formEl} onsubmit={submit} novalidate>
			<div class="grid gap-4">
				<FormError message={form.error} calm={form.calm} />
				<Field id="profile-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={name}
							autocomplete="name"
							maxlength={80}
							oninput={() => form.clear('name')}
						/>
					{/snippet}
				</Field>
				<Field id="profile-email" label={m.field_email()}>
					{#snippet children(props)}
						<Input
							{...props}
							value={shell.account.email}
							type="email"
							readonly
							autocomplete="email"
						/>
					{/snippet}
				</Field>
			</div>
			<div class="flex justify-end pt-4">
				<Button type="submit" disabled={!dirty || form.pending}>
					{form.pending ? m.state_saving() : m.action_save()}
				</Button>
			</div>
		</form>
	</Card>

	<!-- What cannot be undone: the last group. -->
	<Card title={m.account_delete_title()} danger>
		<div class="flex flex-wrap items-center gap-4">
			<p class="min-w-0 flex-1 basis-56 text-sm text-gray-11">{m.account_delete_body()}</p>
			<Button variant="destructive" onclick={() => (deleting = true)}>
				{m.account_delete_action()}
			</Button>
		</div>
	</Card>
</div>

<TypeToConfirm
	bind:open={deleting}
	title={m.account_delete_title()}
	description={m.account_delete_body()}
	name={shell.account.email}
	confirmLabel={m.account_delete_action()}
	onConfirm={remove}
	failure={(error) => (hasCode(error, 'conflict') ? m.account_delete_blocked() : undefined)}
/>
