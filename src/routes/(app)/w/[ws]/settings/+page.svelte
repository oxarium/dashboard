<script lang="ts">
	import { hasCode } from '#lib/api/errors.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import WorkspaceDatabaseSection from '#lib/features/databases/WorkspaceDatabaseSection.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import ExportsCard from '#lib/features/workspace/ExportsCard.svelte';
	import {
		deleteWorkspace,
		purgeAt,
		rememberWorkspace,
		renameWorkspace,
		workspaceStatus
	} from '#lib/features/workspace/api.js';
	import { shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const isOwner = $derived(shell.can('owner'));
	// What the workspace holds stands beside its name; without any of it the name stands alone.
	const wide = $derived(shell.has('databases') || isOwner);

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
			rememberWorkspace(updated);
			name = updated.name;
			toast.success(m.settings_saved());
		});
	}

	// leaving.md: deletion is scheduled, not done. The workspace stays, pending deletion, with
	// its banner and the way back, until purge_at.
	const pendingDeletion = $derived(workspaceStatus(ws) === 'pending_deletion');

	async function remove(typed: string) {
		const updated = await deleteWorkspace(ws.id, typed);
		rememberWorkspace(updated);
		const when = purgeAt(updated);
		toast.success(
			m.workspace_deletion_scheduled({ name: updated.name, date: when ? shortDate(when) : '' })
		);
	}
</script>

<PageHeader title={m.nav_settings()} />

<div
	class={[
		'grid items-start gap-6',
		wide ? 'xl:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]' : 'max-w-2xl'
	]}
>
	{#if wide}
		<div class="grid min-w-0 gap-6">
			{#if shell.has('databases')}
				<WorkspaceDatabaseSection />
			{/if}
			{#if isOwner}
				<ExportsCard workspaceId={ws.id} />
			{/if}
		</div>
	{/if}

	<div class="grid min-w-0 gap-6">
		<Card title={m.settings_general()}>
			<form bind:this={formEl} onsubmit={rename} novalidate>
				<div class="grid gap-4">
					<FormError message={form.error} calm={form.calm} />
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
					<div class="flex justify-end pt-4">
						<Button type="submit" disabled={!dirty || form.pending}>
							{form.pending ? m.state_saving() : m.action_save()}
						</Button>
					</div>
				{/if}
			</form>
		</Card>

		{#if isOwner && !pendingDeletion}
			<!-- What cannot be undone: the last card. -->
			<Card title={m.workspace_delete_title()} danger>
				<div class="flex flex-wrap items-center gap-4">
					<p class="min-w-0 flex-1 basis-56 text-sm text-gray-11">{m.workspace_delete_body()}</p>
					<Button variant="destructive" onclick={() => (deleting = true)}>
						{m.workspace_delete_action()}
					</Button>
				</div>
			</Card>
		{/if}
	</div>
</div>

<TypeToConfirm
	bind:open={deleting}
	title={m.workspace_delete_title()}
	description={m.workspace_delete_body()}
	name={ws.name}
	confirmLabel={m.workspace_delete_action()}
	onConfirm={remove}
	failure={(error) => (hasCode(error, 'conflict') ? m.workspace_delete_blocked() : undefined)}
/>
