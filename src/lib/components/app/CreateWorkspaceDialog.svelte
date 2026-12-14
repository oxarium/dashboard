<script lang="ts">
	import { goto } from '$app/navigation';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { MeResponse } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { createWorkspace } from '#lib/features/workspace/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	let name = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!form.setFields(name.trim() ? {} : { name: m.field_required() })) return;
		await form.run(async () => {
			const workspace = await createWorkspace(name.trim());
			queryClient.setQueryData<MeResponse>(keys.me, (me) =>
				me ? { ...me, workspaces: [...me.workspaces, workspace] } : me
			);
			open = false;
			name = '';
			await goto(to.workspace(workspace.slug));
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<form bind:this={formEl} class="grid gap-4" onsubmit={submit} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.workspace_create_title()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field id="workspace-name" label={m.field_name()} error={form.fields.name}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={name}
						maxlength={64}
						autocomplete="off"
						oninput={() => form.clear('name')}
					/>
				{/snippet}
			</Field>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : m.workspace_create_submit()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
