<script lang="ts">
	import { goto } from '$app/navigation';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { MeResponse } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import WorkspaceDatabaseSection from '#lib/features/databases/WorkspaceDatabaseSection.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { deleteWorkspace, renameWorkspace } from '#lib/features/workspace/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { toast } from 'svelte-sonner';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const isOwner = $derived(shell.can('owner'));

	let name = $state(shell.workspace?.name ?? '');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const dirty = $derived(name.trim() !== ws.name);
	let deleting = $state(false);

	async function rename(event: SubmitEvent) {
		event.preventDefault();
		if (!form.setFields(name.trim() ? {} : { name: m.field_required() })) return;
		await form.run(async () => {
			// The slug stays the same on rename, so links and the current URL keep working.
			const updated = await renameWorkspace(ws.id, name.trim());
			queryClient.setQueryData<MeResponse>(keys.me, (me) =>
				me
					? { ...me, workspaces: me.workspaces.map((w) => (w.id === updated.id ? updated : w)) }
					: me
			);
			name = updated.name;
			toast.success(m.settings_saved());
		});
	}

	async function remove(typed: string) {
		const target = { id: ws.id, name: ws.name };
		await deleteWorkspace(target.id, typed);
		try {
			localStorage.removeItem('last-workspace');
		} catch {
			// Storage unavailable.
		}
		toast.success(m.workspace_deleted({ name: target.name }));
		queryClient.setQueryData<MeResponse>(keys.me, (me) =>
			me ? { ...me, workspaces: me.workspaces.filter((w) => w.id !== target.id) } : me
		);
		queryClient.removeQueries({ queryKey: ['workspace', target.id] });
		await goto(to.home(), { replace: true });
	}
</script>

<PageHeader title={m.nav_settings()} />

<div class="grid max-w-2xl gap-8">
	<section class="rounded-xl border bg-surface" aria-labelledby="workspace-general">
		<form bind:this={formEl} onsubmit={rename} novalidate>
			<div class="grid gap-4 p-5">
				<h2 id="workspace-general" class="text-base font-semibold">{m.settings_general()}</h2>
				<FormError message={form.error} />
				<Field id="workspace-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={name}
							maxlength={64}
							autocomplete="off"
							disabled={!isOwner}
							oninput={() => form.clear('name')}
						/>
					{/snippet}
				</Field>
				<div class="grid gap-1.5">
					<span class="text-sm font-medium">{m.field_slug()}</span>
					<code class="w-fit rounded-md bg-gray-3 px-2 py-1 font-mono text-[12.5px]">
						{ws.slug}
					</code>
				</div>
			</div>
			{#if isOwner}
				<div class="flex justify-end border-t px-5 py-3">
					<Button type="submit" disabled={!dirty || form.pending}>
						{form.pending ? m.state_saving() : m.action_save()}
					</Button>
				</div>
			{/if}
		</form>
	</section>

	{#if shell.has('databases')}
		<WorkspaceDatabaseSection />
	{/if}

	{#if isOwner}
		<section
			class="rounded-xl border border-danger/40 bg-surface"
			aria-labelledby="workspace-danger"
		>
			<div class="flex flex-wrap items-center gap-4 p-5">
				<div class="grid flex-1 gap-1">
					<h2 id="workspace-danger" class="text-base font-semibold">
						{m.workspace_delete_title()}
					</h2>
					<p class="text-sm text-gray-11">{m.workspace_delete_body()}</p>
				</div>
				<Button variant="destructive" onclick={() => (deleting = true)}>
					{m.workspace_delete_action()}
				</Button>
			</div>
		</section>
	{/if}
</div>

<TypeToConfirm
	bind:open={deleting}
	title={m.workspace_delete_title()}
	description={m.workspace_delete_body()}
	name={ws.name}
	confirmLabel={m.workspace_delete_action()}
	onConfirm={remove}
/>
