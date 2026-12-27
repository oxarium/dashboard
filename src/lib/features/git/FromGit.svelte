<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import type { Project } from '#lib/api/types.js';
	import FieldError from '#lib/components/common/FieldError.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import type { FormController } from '#lib/components/common/form.svelte.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import {
		deployKeys,
		linkRepository,
		type GithubRepository
	} from '#lib/features/compute/deploys-api.js';
	import { environmentsQuery } from '#lib/features/environments/api.js';
	import { setVariable } from '#lib/features/variables/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import { deployRepository } from './api';
	import { readEnvFile } from './env-file';
	import SourceFields from './SourceFields.svelte';
	import { useSources } from './sources.svelte.js';
	import { TypedAddress } from './typed-address.svelte.js';

	/**
	 * The part of a new project that comes from a repository: which one, and the variables it needs
	 * from its first build on. The form around it makes the project; then `begin` links and builds.
	 */
	let {
		workspaceId,
		form,
		suggested = $bindable(''),
		called
	}: {
		workspaceId: string;
		form: FormController;
		/** A name for the project. */
		suggested: string;
		/** The field for that name. */
		called: Snippet;
	} = $props();

	const sources = useSources(() => ({ workspaceId, open: true, current: null }));
	const github = $derived(sources.kind === 'github');
	const typed = new TypedAddress();
	let picked = $state<{ account: number; repository: GithubRepository | null }>();
	function pick(value: typeof picked) {
		picked = value;
		form.clear('repository');
	}
	let variables = $state('');
	let shown = $state(false);

	$effect(() => {
		suggested = github ? (picked?.repository?.full_name.split('/').at(-1) ?? '') : typed.name;
	});

	/** Its key has to be added to the repository before a build can read it. */
	export const waits = () => !github && typed.opens === 'key';

	export function check(): Record<string, string> {
		const { bad } = readEnvFile(variables);
		if (bad) shown = true;
		return {
			...(!github
				? typed.problems()
				: picked?.repository
					? {}
					: { repository: m.deploys_repository_pick() }),
			...(bad ? { variables: m.git_variables_bad({ line: bad }) } : {})
		};
	}

	export async function begin(project: Project): Promise<void> {
		const link = await linkRepository(
			project.id,
			github && picked?.repository
				? {
						provider: 'github',
						installation_id: picked.account,
						repository: picked.repository.full_name
					}
				: typed.request
		);
		queryClient.setQueryData(deployKeys.repository(project.id), link);
		// Production comes first.
		const [environment] = await queryClient.ensureQueryData(environmentsQuery(project.id));
		if (!environment) return;
		for (const [key, value] of readEnvFile(variables).values)
			await setVariable(environment.id, key, { value });
		if (waits()) return;
		// The project is there, and its page has the button for another try.
		await deployRepository(project.id, environment.id).catch(toastFailure);
	}
</script>

<SourceFields
	id="project"
	{workspaceId}
	{sources}
	{typed}
	bind:picked={() => picked, pick}
	{form}
/>
{@render called()}
<details bind:open={shown}>
	<summary
		class="w-fit cursor-pointer rounded-sm text-sm font-medium outline-none select-none focus-visible:ring-2 focus-visible:ring-ring"
	>
		{m.nav_variables()}
	</summary>
	<div class="mt-2 grid gap-1.5">
		<Textarea
			bind:value={variables}
			aria-label={m.git_variables()}
			aria-invalid={form.fields.variables ? true : undefined}
			aria-describedby={form.fields.variables ? 'project-variables-error' : undefined}
			placeholder="API_URL=https://api.example.com&#10;API_KEY=…"
			rows={4}
			autocomplete="off"
			autocapitalize="none"
			spellcheck={false}
			class="max-h-48 font-mono text-[13px]"
			oninput={() => form.clear('variables')}
		/>
		<FieldError id="project-variables-error" message={form.fields.variables} />
	</div>
</details>
