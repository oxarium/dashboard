<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Environment } from '#lib/api/types.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EnvBadge from '#lib/components/common/EnvBadge.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import LockIcon from '@lucide/svelte/icons/lock';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { toast } from 'svelte-sonner';
	import CreateEnvironmentDialog from './CreateEnvironmentDialog.svelte';
	import { deleteEnvironment } from './api';

	/** Create and delete a project's environments. Production stays: it can't be deleted. */
	let { projectId, creating = $bindable(false) }: { projectId: string; creating?: boolean } =
		$props();

	const shell = useShell();
	const editable = $derived(shell.can('developer') && shell.has('environments'));
	let removing = $state<Environment | null>(null);
	let confirmOpen = $state(false);

	async function remove() {
		const env = removing;
		if (!env) return;
		await deleteEnvironment(env.id);
		queryClient.setQueryData<Environment[]>(keys.environments(projectId), (list) =>
			list?.filter((e) => e.id !== env.id)
		);
		queryClient.removeQueries({ queryKey: keys.variables(env.id) });
		toast.success(m.environments_deleted({ name: env.name }));
	}
</script>

<section class="overflow-hidden card" aria-labelledby="project-environments">
	<div class="flex items-center gap-3 px-5 pt-5 pb-3">
		<h2 id="project-environments" class="text-base font-semibold">{m.nav_environments()}</h2>
		{#if editable}
			<Button variant="outline" size="sm" class="ml-auto" onclick={() => (creating = true)}>
				{m.environments_create()}
			</Button>
		{/if}
	</div>
	<ul class="divide-y divide-line border-t border-line">
		{#each shell.environments as env (env.id)}
			<li class="flex min-h-12 items-center gap-3 px-5 py-2">
				<span class="truncate font-mono text-[13px] font-medium">{env.name}</span>
				<EnvBadge kind={env.kind} />
				<RelativeTime
					iso={env.created_at}
					class="ml-auto hidden text-[13px] text-gray-11 sm:inline"
				/>
				{#if editable}
					{#if env.kind === 'production'}
						<span
							class="flex size-7 items-center justify-center text-gray-10 max-sm:ml-auto"
							data-tooltip={m.environments_production_protected()}
						>
							<LockIcon class="size-3.5" aria-hidden="true" />
							<span class="sr-only">{m.environments_production_protected()}</span>
						</span>
					{:else}
						<Button
							variant="ghost"
							size="icon-sm"
							class="max-sm:ml-auto"
							aria-label={m.environments_delete_named({ name: env.name })}
							onclick={() => {
								removing = env;
								confirmOpen = true;
							}}
						>
							<Trash2Icon aria-hidden="true" />
						</Button>
					{/if}
				{/if}
			</li>
		{/each}
	</ul>
</section>

<CreateEnvironmentDialog bind:open={creating} {projectId} />
<ConfirmDialog
	bind:open={confirmOpen}
	title={m.environments_delete_title({ name: removing?.name ?? '' })}
	description={m.environments_delete_body({ count: removing?.variables_count ?? 0 })}
	confirmLabel={m.action_delete()}
	onConfirm={remove}
/>
