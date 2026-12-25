<script lang="ts">
	import { patient } from '#lib/patient.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { ApiToken } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyGuide from '#lib/components/common/EmptyGuide.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { consumeQueryFlag } from '#lib/components/common/useQueryFlag.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { PUBLIC_API_URL } from '$app/env/public';
	import ApiAddress from '#lib/features/tokens/ApiAddress.svelte';
	import { revokeToken, tokensQuery } from '#lib/features/tokens/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const tokens = createQuery(() => tokensQuery(ws.id));
	const projects = createInfiniteQuery(() => ({
		...projectsQuery(ws.id),
		enabled: shell.has('projects')
	}));
	const projectList = $derived(projects.data?.pages.flatMap((p) => p.data) ?? []);
	const projectName = (id: string | null | undefined) =>
		id
			? (projectList.find((p) => p.id === id)?.name ?? m.tokens_one_project())
			: m.tokens_all_projects();

	let creating = $state(false);
	// From the first deploy's card: the form is ready for `oxa deploy`.
	let deploying = $state(false);
	function create(forDeploy: boolean) {
		deploying = forDeploy;
		creating = true;
	}
	consumeQueryFlag('create', () => create(false));
	consumeQueryFlag('deploy', () => create(true));

	// The sheet loads on first use (or on hover/focus of its button) to keep this page light.
	const loadSheet = patient(() => import('#lib/features/tokens/CreateTokenSheet.svelte'), true);
	let sheetWanted = $state(false);
	$effect(() => {
		if (creating) sheetWanted = true;
	});

	// The first call a token makes, ready to paste in a terminal.
	const example = $derived(
		`curl ${(PUBLIC_API_URL || location.origin).replace(/\/$/, '')}/v1/workspaces/${ws.id}/projects -H "Authorization: Bearer $OXARIUM_TOKEN"`
	);

	let revoking = $state<ApiToken | null>(null);
	let revokeOpen = $state(false);

	async function revoke() {
		const token = revoking;
		if (!token) return;
		await revokeToken(ws.id, token.id);
		queryClient.setQueryData<ApiToken[]>(keys.tokens(ws.id), (list) =>
			list?.filter((t) => t.id !== token.id)
		);
		void queryClient.invalidateQueries({ queryKey: keys.summary(ws.id) });
		toast.success(m.tokens_revoked({ name: token.name }));
	}
</script>

<PageHeader title={m.nav_tokens()}>
	{#snippet actions()}
		<Button
			onclick={() => create(false)}
			onpointerenter={() => void loadSheet()}
			onfocus={() => void loadSheet()}
		>
			{m.tokens_create()}
		</Button>
	{/snippet}
</PageHeader>

{#if tokens.isPending}
	<RowsSkeleton rows={3} columns={4} />
{:else if tokens.isError}
	<QueryError error={tokens.error} retry={() => tokens.refetch()} />
{:else if (tokens.data ?? []).length === 0}
	<div class="grid gap-6">
		<EmptyGuide
			icon="key-round"
			title={m.tokens_empty()}
			steps={[
				{ title: m.tokens_step1_title(), body: m.tokens_step1_body() },
				{ title: m.tokens_step2_title(), body: m.tokens_step2_body() },
				{ title: m.tokens_step3_title(), body: m.tokens_step3_body() }
			]}
			code={example}
			codeLabel={m.tokens_code_copy()}
		/>
		<ApiAddress />
	</div>
{:else}
	<Card title={m.nav_tokens()} count={formatNumber((tokens.data ?? []).length)} flush>
		{#if (tokens.data ?? []).some((token) => !token.expires_at)}
			<div
				class="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-warning-subtle px-5 py-2 text-sm"
				role="status"
			>
				{m.tokens_no_expiry_note()}
			</div>
		{/if}
		<Table.Root class={IN_CARD}>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head>{m.field_name()}</Table.Head>
					<Table.Head class="hidden lg:table-cell">{m.tokens_scopes()}</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.tokens_project()}</Table.Head>
					<Table.Head class="hidden text-right sm:table-cell">{m.tokens_last_used()}</Table.Head>
					<Table.Head class="hidden text-right sm:table-cell">{m.field_expires()}</Table.Head>
					<Table.Head class="w-24"><span class="sr-only">{m.field_actions()}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each tokens.data ?? [] as token (token.id)}
					<Table.Row>
						<Table.Cell>
							<div class="grid min-w-28 leading-tight">
								<span class="font-medium wrap-anywhere whitespace-normal">{token.name}</span>
								<span class="flex flex-wrap items-center gap-x-3 text-sm text-gray-11">
									<span class="font-mono text-[13px]">{token.prefix}…</span>
									<ActorLabel actor={token.created_by} />
									{#if !token.expires_at}
										<span class="text-warning-text sm:hidden">{m.tokens_no_expiry()}</span>
									{/if}
								</span>
							</div>
						</Table.Cell>
						<Table.Cell class="hidden lg:table-cell">
							<ul class="flex max-w-80 flex-wrap gap-x-3">
								{#each token.scopes as scope (scope)}
									<li class="font-mono text-[13px] leading-5 text-gray-11">
										{scope}
									</li>
								{/each}
							</ul>
						</Table.Cell>
						<Table.Cell class="hidden md:table-cell">{projectName(token.project_id)}</Table.Cell>
						<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
							{#if token.last_used_at}<RelativeTime
									iso={token.last_used_at}
								/>{:else}{m.tokens_never_used()}{/if}
						</Table.Cell>
						<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
							{#if token.expires_at}<RelativeTime iso={token.expires_at} />{:else}<span
									class="text-warning-text"
								>
									{m.tokens_no_expiry()}
								</span>{/if}
						</Table.Cell>
						<Table.Cell class="text-right">
							<Button
								variant="ghost"
								size="sm"
								class="text-danger-text"
								onclick={() => {
									revoking = token;
									revokeOpen = true;
								}}
							>
								{m.action_revoke()}
							</Button>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</Card>
{/if}

{#if sheetWanted}
	{#await loadSheet() then { default: CreateTokenSheet }}
		<CreateTokenSheet
			bind:open={creating}
			{deploying}
			workspaceId={ws.id}
			projects={projectList}
			role={shell.role}
		/>
	{/await}
{/if}
<ConfirmDialog
	bind:open={revokeOpen}
	title={m.tokens_revoke_title({ name: revoking?.name ?? '' })}
	description={m.tokens_revoke_body()}
	confirmLabel={m.action_revoke()}
	onConfirm={revoke}
/>
