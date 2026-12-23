<script lang="ts">
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { dataApiObjectsQuery, updateDataApi, type DataApi, type DataApiObject } from './api';
	import { CLOSED_REASON, OBJECT_STATE } from './labels';

	/**
	 * Before the switch: what it opens to the internet, read from production's database. Tables
	 * without row level security stay closed, and say why. Switching on asks for a recent sign-in
	 * (the API layer does that); a server too old for it says so here.
	 */
	let {
		open = $bindable(false),
		projectId,
		api,
		onenabled
	}: {
		open?: boolean;
		projectId: string;
		api: DataApi;
		onenabled: (next: DataApi) => void;
	} = $props();

	const production = $derived(
		api.environments.find((env) => env.kind === 'production' && env.database_id) ??
			api.environments.find((env) => env.database_id)
	);
	const objects = createQuery(() => ({
		...dataApiObjectsQuery(projectId, production?.environment_id ?? ''),
		enabled: open && Boolean(production)
	}));
	const groups = $derived.by(() => {
		const all = objects.data?.data ?? [];
		return (['open', 'no_policy', 'closed'] as const)
			.map((state) => ({ state, items: all.filter((o) => o.state === state) }))
			.filter((group) => group.items.length > 0);
	});
	const name = (o: DataApiObject) =>
		`${o.schema}.${o.name}${o.kind === 'function' ? `(${o.signature ?? ''})` : ''}`;

	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	async function enable(event: SubmitEvent) {
		event.preventDefault();
		// A server too old for the Data API answers `data_api_not_ready`; its copy names the fix.
		await form.run(async () => {
			onenabled(await updateDataApi(projectId, api, { enabled: true }));
			open = false;
			toast.success(m.data_api_turned_on());
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-xl">
		<form bind:this={formEl} class="grid gap-4" onsubmit={enable} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.data_api_turn_on_title()}</Dialog.Title>
				<Dialog.Description>
					{production
						? m.data_api_turn_on_body({ env: production.name })
						: m.data_api_no_database()}
				</Dialog.Description>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#if production}
				{#if objects.isPending}
					<RowsSkeleton rows={4} columns={2} />
				{:else if objects.isError}
					<QueryError error={objects.error} retry={() => objects.refetch()} />
				{:else}
					<div class="grid max-h-80 gap-4 overflow-y-auto" data-testid="data-api-preview">
						{#each groups as group (group.state)}
							{@const word = OBJECT_STATE[group.state]}
							<section aria-labelledby="data-api-group-{group.state}" class="grid gap-1.5">
								<h3
									id="data-api-group-{group.state}"
									class="flex items-center gap-2 text-sm font-medium"
								>
									<span class={word.dot} aria-hidden="true"></span>
									{word.label()}
									<span class="font-normal text-gray-11 tabular-nums">{group.items.length}</span>
								</h3>
								<ul class="grid gap-1 text-[13px]">
									{#each group.items as item (name(item))}
										<li class="flex items-baseline gap-3">
											<span class="min-w-0 flex-1 truncate font-mono">{name(item)}</span>
											{#if item.reason}
												<span class="text-gray-11">{CLOSED_REASON[item.reason]()}</span>
											{/if}
										</li>
									{/each}
								</ul>
							</section>
						{/each}
					</div>
				{/if}
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button
					type="submit"
					data-testid="data-api-confirm"
					disabled={form.pending || !objects.isSuccess}
				>
					{form.pending ? m.state_working() : m.data_api_turn_on()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
