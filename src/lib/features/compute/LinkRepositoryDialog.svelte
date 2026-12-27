<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import SourceFields from '#lib/features/git/SourceFields.svelte';
	import { useSources } from '#lib/features/git/sources.svelte.js';
	import { TypedAddress } from '#lib/features/git/typed-address.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import {
		deployKeys,
		linkRepository,
		PREVIEW_MODES,
		type GithubRepository,
		type LinkRepository,
		type PreviewMode,
		type RepositoryLink
	} from './deploys-api';

	/** Which repository this project is deployed from, by which branch. `current` prefills a change. */
	let {
		open = $bindable(false),
		projectId,
		workspaceId,
		current
	}: {
		open?: boolean;
		projectId: string;
		workspaceId: string;
		current: RepositoryLink | null;
	} = $props();

	const PREVIEWS: Record<PreviewMode, () => string> = {
		pull_requests: m.deploys_previews_pull_requests,
		all_branches: m.deploys_previews_all_branches,
		off: m.deploys_previews_off
	};

	const sources = useSources(() => ({ workspaceId, open, current }));
	const github = $derived(sources.kind === 'github');
	let typed = $state.raw(new TypedAddress());
	let picked = $state<{ account: number; repository: GithubRepository | null }>();
	let branch = $state('');
	let chosenPreviews = $state<PreviewMode>();
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	// Start from what is linked now.
	$effect(() => {
		if (!open) return;
		typed = new TypedAddress(current);
		picked = undefined;
		branch = current?.production_branch ?? '';
		chosenPreviews = current?.previews;
	});

	/** Pull requests are told by GitHub's app only (compute.md, "Any other Git"). */
	const modes = $derived(PREVIEW_MODES.filter((mode) => github || mode !== 'pull_requests'));
	const previews = $derived(
		chosenPreviews && modes.includes(chosenPreviews)
			? chosenPreviews
			: github
				? 'pull_requests'
				: 'off'
	);
	const linked = $derived(current?.provider === 'github' ? current : null);
	const repository = $derived(picked?.repository?.full_name ?? linked?.repository);
	const defaultBranch = $derived(github ? picked?.repository?.default_branch : undefined);
	const ready = $derived(!sources.loading && (!github || sources.accounts.length > 0));

	function pick(value: typeof picked) {
		picked = value;
		form.clear('repository');
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!ready) return;
		let request: LinkRepository;
		if (github) {
			const installation = picked?.account ?? linked?.installation_id;
			if (!repository || !installation) {
				form.setFields({ repository: m.deploys_repository_pick() });
				return;
			}
			request = { provider: 'github', installation_id: installation, repository };
		} else {
			if (!form.setFields(typed.problems())) return;
			request = typed.request;
		}
		await form.run(async () => {
			const link = await linkRepository(projectId, {
				...request,
				production_branch: branch.trim() || null,
				previews
			});
			queryClient.setQueryData(deployKeys.repository(projectId), link);
			toast.success(m.deploys_repository_linked({ repository: link.repository }));
			open = false;
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-4">
			<Dialog.Header>
				<Dialog.Title>{m.deploys_repository_connect()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<SourceFields
				id="repository"
				{workspaceId}
				{sources}
				{typed}
				bind:picked={() => picked, pick}
				{current}
				{form}
			/>

			{#if ready}
				<div class="grid gap-4 sm:grid-cols-2">
					<Field
						id="repository-branch"
						label={m.deploys_production_branch()}
						error={form.fields.production_branch}
					>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={branch}
								placeholder={defaultBranch
									? m.deploys_branch_default({ branch: defaultBranch })
									: github
										? undefined
										: m.git_branch_default()}
								maxlength={255}
								autocomplete="off"
								autocapitalize="none"
								spellcheck={false}
								class="font-mono text-[13px]"
								oninput={() => form.clear('production_branch')}
							/>
						{/snippet}
					</Field>
					<div class="grid content-start gap-1.5">
						<Label id="repository-previews-label">{m.deploys_previews()}</Label>
						<Select.Root
							type="single"
							value={previews}
							onValueChange={(value) => (chosenPreviews = value as PreviewMode)}
						>
							<Select.Trigger class="w-full" aria-labelledby="repository-previews-label">
								{PREVIEWS[previews]()}
							</Select.Trigger>
							<Select.Content>
								{#each modes as option (option)}
									<Select.Item value={option} label={PREVIEWS[option]()}>
										{PREVIEWS[option]()}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</div>
			{/if}

			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				{#if ready}
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_working() : m.deploys_connect()}
					</Button>
				{/if}
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
