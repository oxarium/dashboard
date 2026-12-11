<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { MeResponse } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { updateProfile } from '#lib/features/account/api.js';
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
</script>

<PageHeader title={m.nav_profile()} />

<section class="max-w-2xl rounded-xl border bg-surface">
	<form bind:this={formEl} onsubmit={submit} novalidate>
		<div class="grid gap-4 p-5">
			<FormError message={form.error} />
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
		<div class="flex justify-end border-t px-5 py-3">
			<Button type="submit" disabled={!dirty || form.pending}>
				{form.pending ? m.state_saving() : m.action_save()}
			</Button>
		</div>
	</form>
</section>
