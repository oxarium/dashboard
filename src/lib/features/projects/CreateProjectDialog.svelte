<script lang="ts">
	import { goto } from '$app/navigation';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Project } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { CANNOT_BUILD } from '#lib/features/git/cannot-build.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { patient } from '#lib/patient.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { untrack } from 'svelte';
	import StartFrom, { type Start } from './StartFrom.svelte';
	import { createProject, renameProject } from './api';

	let {
		open = $bindable(false),
		workspaceId,
		workspaceSlug
	}: { open?: boolean; workspaceId: string; workspaceSlug: string } = $props();

	const shell = useShell();
	/** A repository is linked by an admin only, and built only where the server can. */
	const git = $derived(shell.has('git') && shell.can('admin'));
	const why = $derived(
		!git && shell.can('admin') && !shell.cloud && shell.cannotBuild
			? CANNOT_BUILD[shell.cannotBuild]()
			: undefined
	);
	const ways = $derived(git || Boolean(why));
	let start = $state<Start>('git');
	const fromGit = $derived(git && start === 'git');
	const loadFromGit = patient(() => import('#lib/features/git/FromGit.svelte'), true);

	let typedName = $state<string>();
	let suggested = $state('');
	const name = $derived(typedName ?? (fromGit ? suggested : ''));
	// Whoever fills it in, the person or the address, answers what was said about it.
	$effect(() => {
		void name;
		untrack(() => form.clear('name'));
	});
	let source = $state<{
		check: () => Record<string, string>;
		begin: (project: Project) => Promise<void>;
		waits: () => boolean;
	}>();
	/** Made by a try whose next step failed: another one goes on with it. */
	let made: Project | undefined;
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (open) return;
		typedName = undefined;
		start = 'git';
		made = undefined;
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (fromGit && !source) return;
		const wrong = {
			...(fromGit ? source?.check() : {}),
			...(name.trim() ? {} : { name: m.field_required() })
		};
		if (!form.setFields(wrong)) return;
		await form.run(
			async () => {
				if (!made) made = await createProject(workspaceId, name.trim());
				else if (made.name !== name.trim()) made = await renameProject(made.id, name.trim());
				queryClient.setQueryData(keys.project(made.id), made);
				void queryClient.invalidateQueries({ queryKey: keys.projects(workspaceId) });
				void queryClient.invalidateQueries({ queryKey: keys.summary(workspaceId) });
				if (fromGit) await source?.begin(made);
				const { id } = made;
				open = false;
				await goto(to.project(workspaceSlug, id));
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
	<Dialog.Content class={ways ? 'sm:max-w-md' : undefined}>
		<form bind:this={formEl} class="grid gap-4" onsubmit={submit} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.projects_create()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#if ways}
				<StartFrom
					bind:value={() => (git ? start : 'computer'), (value) => (start = value)}
					{why}
					apps={shell.has('apps') ? to.apps(workspaceSlug) : undefined}
					onleave={() => (open = false)}
				/>
			{/if}
			{#snippet called()}
				<Field id="project-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={() => name, (value) => (typedName = value)}
							maxlength={64}
							autocomplete="off"
						/>
					{/snippet}
				</Field>
			{/snippet}
			{#if fromGit}
				{#await loadFromGit() then { default: FromGit }}
					<FromGit bind:this={source} bind:suggested {workspaceId} {form} {called} />
				{/await}
			{:else}
				{@render called()}
			{/if}
			<Dialog.Footer>
				{#if shell.has('apps') && !ways}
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
					{form.pending
						? m.state_working()
						: !fromGit
							? m.projects_create()
							: source?.waits()
								? m.action_continue()
								: m.compute_new_submit()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
