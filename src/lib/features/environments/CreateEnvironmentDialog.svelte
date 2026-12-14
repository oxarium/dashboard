<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Environment } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { createEnvironment, ENVIRONMENT_NAME } from './api';

	let { open = $bindable(false), projectId }: { open?: boolean; projectId: string } = $props();

	let name = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const invalid = $derived(name.length > 0 && !ENVIRONMENT_NAME.test(name));

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		if (!name) errors.name = m.field_required();
		else if (invalid) errors.name = m.environments_name_invalid();
		if (!form.setFields(errors)) return;
		await form.run(
			async () => {
				const env = await createEnvironment(projectId, name);
				queryClient.setQueryData<Environment[]>(keys.environments(projectId), (list) =>
					list ? [...list, env] : list
				);
				void queryClient.invalidateQueries({ queryKey: keys.environments(projectId) });
				toast.success(m.environments_created({ name: env.name }));
				open = false;
				name = '';
			},
			{
				onError: (error) => {
					if (error.code === 'name_taken' || error.code === 'conflict') {
						form.fields = { name: m.error_name_taken() };
						return true;
					}
					return false;
				}
			}
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<form bind:this={formEl} class="grid gap-4" onsubmit={submit} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.environments_create()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field
				id="environment-name"
				label={m.field_name()}
				error={form.fields.name ?? (invalid ? m.environments_name_invalid() : undefined)}
			>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={name}
						maxlength={40}
						autocomplete="off"
						autocapitalize="off"
						spellcheck={false}
						placeholder="staging"
						class="font-mono"
						oninput={() => {
							name = name.toLowerCase().replace(/[\s_]/g, '-');
							form.clear('name');
						}}
					/>
				{/snippet}
			</Field>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending || invalid}>
					{form.pending ? m.state_working() : m.environments_create()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
