<script lang="ts">
	import type { Approval } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { approvalActionLabel, isRetryApproval } from './actions';

	/** Who wants what, where. */
	let { approval, workspace }: { approval: Approval; workspace: string } = $props();
	const r = $derived(approval.resource);
	const isDatabase = $derived(approval.action.startsWith('database.'));
	const isCutover = $derived((approval.action as string) === 'migration.cutover');
	const isDataApi = $derived((approval.action as string) === 'data_api.update');
	const href = $derived(
		isCutover
			? to.projectImports(workspace, r.project_id)
			: isDatabase || isDataApi
				? to.database(
						workspace,
						r.project_id,
						r.environment_name,
						isDataApi ? 'settings' : undefined
					)
				: to.variables(workspace, r.project_id, r.environment_name)
	);
</script>

<div class="grid min-w-0 gap-1">
	<p class="flex flex-wrap items-center gap-x-2 gap-y-1">
		<span class="font-medium">{approvalActionLabel(approval.action)}</span>
		{#if r.key}
			<code class="font-mono text-[13px]">{r.key}</code>
		{:else if r.database_ref}
			<code class="font-mono text-[13px]">{r.database_ref}</code>
		{/if}
		{#if approval.action === 'variable.set'}
			<span class="text-sm text-gray-11">
				{r.replaces_existing ? m.approvals_replaces() : m.approvals_new_key()}
			</span>
		{/if}
	</p>
	{#if (isDatabase || isCutover || isDataApi) && r.detail}
		<!-- What will happen, from the server (a time, a login, or the start of a query): plain text. -->
		<p
			class="line-clamp-3 max-w-prose rounded-md bg-gray-2 px-2 py-1 font-mono text-[12.5px] break-words whitespace-pre-wrap"
			title={r.detail}
		>
			{r.detail}
		</p>
	{/if}
	<p class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-11">
		<ActorLabel actor={approval.requested_by} />
		<span class="flex items-center gap-x-1.5">
			<a class="hover:text-foreground hover:underline" href={to.project(workspace, r.project_id)}>
				{r.project_name}
			</a>
			<span aria-hidden="true">/</span>
			<a class="font-mono text-[13px] hover:text-foreground hover:underline" {href}>
				{r.environment_name}
			</a>
		</span>
		<RelativeTime iso={approval.requested_at} />
	</p>
	{#if approval.status === 'pending' && isRetryApproval(approval.action)}
		<p class="text-sm text-gray-11">{m.approvals_retry_note()}</p>
	{/if}
	{#if approval.reason}
		<!-- The requester's own words (X-Change-Reason); plain text, informational only. -->
		<p class="text-sm break-words">
			<span class="text-gray-11">{m.change_reason()}:</span>
			{approval.reason}
		</p>
	{/if}
</div>
