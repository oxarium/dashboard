<script lang="ts">
	import { patient } from '#lib/patient.js';
	import { goto } from '$app/navigation';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { consumeQueryFlag } from '#lib/components/common/useQueryFlag.svelte.js';
	import EnvironmentsCard from '#lib/features/environments/EnvironmentsCard.svelte';
	import { deleteProject, renameProject } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { toast } from 'svelte-sonner';

	const loadDefinitionsCard = patient(() => import('#lib/features/compute/DefinitionsCard.svelte'));
	const loadDeploysCard = patient(() => import('#lib/features/compute/DeploysCard.svelte'));
	const shell = useShell();
	const project = $derived(shell.project!);
	const ws = $derived(shell.workspace!);

	let name = $state(shell.project?.name ?? '');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const dirty = $derived(name.trim() !== project.name);
	let deleting = $state(false);
	let creatingEnvironment = $state(false);
	consumeQueryFlag('environment', () => (creatingEnvironment = true));

	async function rename(event: SubmitEvent) {
		event.preventDefault();
		if (!form.setFields(name.trim() ? {} : { name: m.field_required() })) return;
		await form.run(
			async () => {
				const updated = await renameProject(project.id, name.trim());
				queryClient.setQueryData(keys.project(project.id), updated);
				void queryClient.invalidateQueries({ queryKey: keys.projects(ws.id) });
				name = updated.name;
				toast.success(m.settings_saved());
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

	async function remove(typed: string) {
		const target = { id: project.id, name: project.name, ws: ws.id, slug: ws.slug };
		await deleteProject(target.id, typed);
		toast.success(m.projects_deleted({ name: target.name }));
		await goto(to.projects(target.slug), { replace: true });
		queryClient.removeQueries({ queryKey: keys.project(target.id) });
		void queryClient.invalidateQueries({ queryKey: ['workspace', target.ws] });
	}
</script>

<PageHeader title={m.nav_project_settings()} />

<div class="grid max-w-2xl gap-10">
	<section aria-labelledby="project-general">
		<form bind:this={formEl} onsubmit={rename} novalidate>
			<div class="grid gap-4">
				<h2 id="project-general" class="sr-only">{m.settings_general()}</h2>
				<FormError message={form.error} calm={form.calm} />
				<Field id="project-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={name}
							maxlength={64}
							autocomplete="off"
							disabled={!shell.can('developer')}
							oninput={() => form.clear('name')}
						/>
					{/snippet}
				</Field>
				<div class="grid gap-1.5">
					<span class="text-sm font-medium">{m.field_project_id()}</span>
					<code class="w-fit font-mono text-[13px] select-all">
						{project.id}
					</code>
				</div>
			</div>
			{#if shell.can('developer')}
				<div class="pt-4">
					<Button type="submit" disabled={!dirty || form.pending}>
						{form.pending ? m.state_saving() : m.action_save()}
					</Button>
				</div>
			{/if}
		</form>
	</section>

	<EnvironmentsCard projectId={project.id} bind:creating={creatingEnvironment} />

	{#if shell.has('compute')}
		{#await loadDefinitionsCard() then { default: DefinitionsCard }}
			<DefinitionsCard projectId={project.id} />
		{/await}
		{#await loadDeploysCard() then { default: DeploysCard }}
			<DeploysCard projectId={project.id} workspaceId={ws.id} />
		{/await}
	{/if}

	{#if shell.can('admin')}
		<section aria-labelledby="project-danger">
			<div class="flex flex-wrap items-center gap-4">
				<div class="grid flex-1 gap-1">
					<h2 id="project-danger" class="text-sm font-medium">{m.projects_delete_title()}</h2>
					<p class="text-sm text-gray-11">{m.projects_delete_body()}</p>
				</div>
				<Button variant="destructive" onclick={() => (deleting = true)}>
					{m.projects_delete_action()}
				</Button>
			</div>
		</section>
	{/if}
</div>

<TypeToConfirm
	bind:open={deleting}
	title={m.projects_delete_title()}
	description={m.projects_delete_body()}
	name={project.name}
	confirmLabel={m.projects_delete_action()}
	onConfirm={remove}
/>
