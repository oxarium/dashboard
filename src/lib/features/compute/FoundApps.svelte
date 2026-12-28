<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { deployRepository } from '#lib/features/git/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { definitionKeys, foundQuery } from './definitions-api';

	/**
	 * Of several apps in the repository, those that nobody has chosen yet: rows of the list where
	 * they would stand. One click builds and starts it.
	 */
	let { projectId, environmentId }: { projectId: string; environmentId: string } = $props();

	const found = createQuery(() => foundQuery(projectId));
	let busy = $state(false);

	async function add(name: string) {
		busy = true;
		try {
			const { number } = await deployRepository(projectId, environmentId, null, {
				apps: [name]
			});
			toast.success(m.compute_new_started({ number }));
			await queryClient.invalidateQueries({ queryKey: definitionKeys.list(projectId) });
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = false;
		}
	}
</script>

{#each found.data ?? [] as app (app.name)}
	<li class="row min-h-11 gap-3 text-[13px]" data-testid="app-found">
		<span class="flex min-w-0 flex-1 items-baseline gap-2 py-2.5">
			<span class="truncate font-mono text-sm font-medium">{app.name}</span>
			<span class="shrink-0 text-gray-11">
				{app.kind === 'worker' ? m.compute_kind_worker() : app.framework}
			</span>
			<span class="truncate font-mono text-[12.5px] text-gray-11">{app.root}</span>
		</span>
		<Button
			size="sm"
			variant="outline"
			disabled={busy}
			aria-label="{m.action_add()}: {app.name}"
			onclick={() => add(app.name)}
		>
			{m.action_add()}
		</Button>
	</li>
{/each}
