<script lang="ts">
	import { goto } from '$app/navigation';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createProject } from './api';

	let {
		open = $bindable(false),
		workspaceId,
		workspaceSlug
	}: { open?: boolean; workspaceId: string; workspaceSlug: string } = $props();

	const shell = useShell();
	let name = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!form.setFields(name.trim() ? {} : { name: m.field_required() })) return;
		await form.run(
			async () => {
				const project = await createProject(workspaceId, name.trim());
				queryClient.setQueryData(keys.project(project.id), project);
				void queryClient.invalidateQueries({ queryKey: keys.projects(workspaceId) });
				void queryClient.invalidateQueries({ queryKey: keys.summary(workspaceId) });
				open = false;
				name = '';
				await goto(to.project(workspaceSlug, project.id));
			},
			{
				onError: (error) => {
					if (error.code === 'name_taken') {
						form.fields = { name: error.message };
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
				<Dialog.Title>{m.projects_create()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field id="project-name" label={m.field_name()} error={form.fields.name}>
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
				{#if shell.has('apps')}
					<!-- An app is a project too: who came for WordPress is one step away from it. -->
					<Button
						variant="ghost"
						class="sm:mr-auto"
						href={to.apps(workspaceSlug)}
						onclick={() => (open = false)}
					>
						{m.apps_install_one()}
					</Button>
				{/if}
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : m.projects_create()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
