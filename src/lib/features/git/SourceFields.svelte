<script lang="ts">
	import FieldError from '#lib/components/common/FieldError.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import type { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import type { GithubRepository, RepositoryLink } from '#lib/features/compute/deploys-api.js';
	import Choice from '#lib/features/ledger/Choice.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import AddressFields from './AddressFields.svelte';
	import GithubPicker from './GithubPicker.svelte';
	import type { Sources } from './sources.svelte.js';
	import type { TypedAddress } from './typed-address.svelte.js';

	/** Which repository: by its address, or one that the GitHub App may read. */
	let {
		id,
		workspaceId,
		sources,
		typed,
		picked = $bindable(),
		current = null,
		form
	}: {
		id: string;
		workspaceId: string;
		sources: Sources;
		typed: TypedAddress;
		picked: { account: number; repository: GithubRepository | null } | undefined;
		current?: RepositoryLink | null;
		form: FormController;
	} = $props();

	const shell = useShell();
	const LABEL = { address: m.git_source_address, github: m.git_source_github };
	const { installations } = $derived(sources);
</script>

{#if sources.loading}
	<div class="grid gap-2" aria-busy="true">
		<Skeleton class="h-9" />
		<Skeleton class="h-9" />
	</div>
{:else}
	{#if sources.kinds.length > 1}
		<Choice
			bind:value={() => sources.kind, (value) => (sources.kind = value)}
			name="{id}-source"
			legend={m.deploys_repository()}
			hideLegend
			options={sources.kinds.map((value) => ({ value, label: LABEL[value]() }))}
		/>
	{/if}
	{#if sources.kind === 'address'}
		<AddressFields {typed} {form} {id} />
	{:else if installations.isError}
		<FormError message={installations.error.message} />
	{:else if !installations.data?.configured}
		<p class="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
			<span class="flex-1">{m.deploys_no_app()}</span>
			{#if shell.operator}
				<a
					href={to.serversGithub()}
					class="rounded font-medium text-accent-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
				>
					{m.deploys_no_app_register()}
				</a>
			{/if}
		</p>
	{:else if sources.accounts.length === 0}
		<div><Button type="button" onclick={sources.install}>{m.deploys_install()}</Button></div>
	{:else}
		<GithubPicker
			{workspaceId}
			accounts={sources.accounts}
			current={current?.provider === 'github' ? current : null}
			bind:chosen={picked}
			oninstall={sources.install}
		/>
		<FieldError id="{id}-repository-error" message={form.fields.repository} />
	{/if}
{/if}
