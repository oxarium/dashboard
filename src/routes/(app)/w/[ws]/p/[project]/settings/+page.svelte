<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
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
	import { deleteProject, projectEndQuery, renameProject } from '#lib/features/projects/api.js';
	import { formatNumber, tag } from '#lib/i18n/format.js';
	import { createQuery } from '@tanstack/svelte-query';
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
	// The number of what goes with it, never a list; read when the dialog opens.
	const ending = createQuery(() => ({ ...projectEndQuery(project.id), enabled: deleting }));
	const one = (count: number) => new Intl.PluralRules(tag()).select(count) === 'one';
	const deleteBody = $derived.by(() => {
		const end = ending.data;
		const parts = [
			end && end.users > 0
				? (one(end.users) ? m.projects_delete_users_one : m.projects_delete_users)({
						count: formatNumber(end.users)
					})
				: null,
			end && end.databases > 0
				? (one(end.databases) ? m.projects_delete_databases_one : m.projects_delete_databases)({
						count: formatNumber(end.databases)
					})
				: null
		].filter((part) => part !== null);
		const goes =
			parts.length === 2
				? m.projects_delete_goes_two({ first: parts[0], second: parts[1] })
				: parts.length === 1
					? m.projects_delete_goes_one({ what: parts[0] })
					: null;
		return goes ? `${goes} ${m.projects_delete_body()}` : m.projects_delete_body();
	});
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

<!-- What the project is made of leads; what it is called, and its end, stand in the rail. -->
<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
	<div class="grid min-w-0 gap-6">
		{#if shell.has('compute')}
			{#await loadDeploysCard() then { default: DeploysCard }}
				<DeploysCard projectId={project.id} workspaceId={ws.id} />
			{/await}
		{/if}
		<EnvironmentsCard projectId={project.id} bind:creating={creatingEnvironment} />
		<!-- Those of an app are what its compose file says. -->
		{#if shell.has('compute') && !project.app}
			{#await loadDefinitionsCard() then { default: DefinitionsCard }}
				<DefinitionsCard projectId={project.id} />
			{/await}
		{/if}
	</div>

	<div class="grid min-w-0 gap-6">
		<Card title={m.settings_general()}>
			<form bind:this={formEl} onsubmit={rename} novalidate class="grid gap-4">
				<FormError message={form.error} calm={form.calm} />
				<Field id="project-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<div class="flex gap-2">
							<Input
								{...props}
								bind:value={name}
								maxlength={64}
								autocomplete="off"
								disabled={!shell.can('developer')}
								oninput={() => form.clear('name')}
							/>
							{#if shell.can('developer')}
								<Button type="submit" variant="outline" disabled={!dirty || form.pending}>
									{form.pending ? m.state_saving() : m.action_save()}
								</Button>
							{/if}
						</div>
					{/snippet}
				</Field>
				<div class="grid gap-1.5">
					<span class="text-sm font-medium">{m.field_project_id()}</span>
					<span class="flex min-w-0 items-center gap-1">
						<code class="truncate font-mono text-[13px] select-all">{project.id}</code>
						<CopyButton value={project.id} variant="ghost" size="icon-sm" />
					</span>
				</div>
			</form>
		</Card>

		{#if shell.can('admin')}
			<!-- What cannot be undone: the last card. -->
			<Card title={m.projects_delete_title()} danger>
				<Button variant="destructive" class="w-full" onclick={() => (deleting = true)}>
					{m.projects_delete_action()}
				</Button>
			</Card>
		{/if}
	</div>
</div>

<TypeToConfirm
	bind:open={deleting}
	title={m.projects_delete_title()}
	description={deleteBody}
	name={project.name}
	confirmLabel={m.projects_delete_action()}
	onConfirm={remove}
/>
