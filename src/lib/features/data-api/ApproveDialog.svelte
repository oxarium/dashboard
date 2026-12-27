<script lang="ts">
	import type { Approval } from '#lib/api/types.js';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { approve } from '#lib/features/approvals/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { dataApiObjectsQuery, dataApiQuery, type DataApiSetting } from './api';
	import { changesOf, schemasOpened } from './changes';
	import ObjectsPreview from './ObjectsPreview.svelte';

	/**
	 * Before a token's request for the Data API is approved: what it changes of the setting, and
	 * what it opens of production's database, both as they are now, not as they were when it was
	 * asked for. The server refuses a request whose setting has changed since.
	 */
	let {
		open = $bindable(false),
		approval,
		asked,
		onapproved
	}: {
		open?: boolean;
		approval: Approval;
		asked: DataApiSetting;
		onapproved: (decided: Approval) => void;
	} = $props();

	const projectId = $derived(approval.resource.project_id);
	const api = createQuery(() => ({ ...dataApiQuery(projectId), enabled: open, staleTime: 0 }));
	const changes = $derived(api.data ? changesOf(api.data, asked) : []);
	const opened = $derived(api.data ? schemasOpened(api.data, asked) : []);
	const production = $derived(
		api.data?.environments.find((env) => env.kind === 'production' && env.database_id)
	);
	const listed = $derived(Boolean(production) && opened.length > 0);
	const objects = createQuery(() => ({
		...dataApiObjectsQuery(projectId, production?.environment_id ?? '', opened),
		enabled: open && listed,
		staleTime: 0
	}));
	// Nothing is approved on an old setting or on a list that is still on its way.
	const read = $derived(
		api.isSuccess &&
			api.isFetchedAfterMount &&
			(!listed || (objects.isSuccess && !objects.isFetching))
	);

	const title = $derived(
		!api.data || asked.enabled === api.data.enabled
			? m.data_api_change_title()
			: asked.enabled
				? m.data_api_turn_on_title()
				: m.data_api_turn_off_title()
	);

	const form = new FormController();
	async function send(event: SubmitEvent) {
		event.preventDefault();
		await form.run(
			async () => {
				const decided = await approve(approval.id);
				open = false;
				onapproved(decided);
			},
			{
				onError: (error) => {
					if (error.problem !== 'data_api_changed') return;
					form.error = m.data_api_request_outdated();
					return true;
				}
			}
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-xl">
		<form class="grid gap-4" onsubmit={send} novalidate>
			<Dialog.Header>
				<Dialog.Title>{title}</Dialog.Title>
				{#if api.data?.enabled && !asked.enabled}
					<Dialog.Description>{m.data_api_request_off()}</Dialog.Description>
				{/if}
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#if api.isPending}
				<RowsSkeleton rows={4} columns={2} />
			{:else if api.isError}
				<QueryError error={api.error} retry={() => api.refetch()} />
			{:else}
				{#if changes.length > 0}
					<dl class="grid gap-3" data-testid="data-api-changes">
						{#each changes as change (change.field)}
							<div class="grid gap-x-4 gap-y-0.5 sm:grid-cols-[13rem_minmax(0,1fr)]">
								<dt class="text-gray-11">{change.label}</dt>
								<dd class="min-w-0 break-words">
									{#if change.from !== undefined}
										<span class="text-gray-11">{change.from} →</span>
									{/if}
									<span class="font-medium">{change.to}</span>
									{#if change.risk}
										<span class="block text-[13px] text-gray-11">{change.risk}</span>
									{/if}
								</dd>
							</div>
						{/each}
					</dl>
				{/if}
				{#if listed && production}
					<div class="grid gap-3 border-t border-line pt-4">
						<p>{m.data_api_turn_on_body({ env: production.name })}</p>
						{#if objects.isPending}
							<RowsSkeleton rows={4} columns={2} />
						{:else if objects.isError}
							<QueryError error={objects.error} retry={() => objects.refetch()} />
						{:else}
							<ObjectsPreview objects={objects.data.data} />
						{/if}
					</div>
				{/if}
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" data-testid="data-api-approve" disabled={form.pending || !read}>
					{form.pending ? m.state_working() : m.approvals_approve()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
