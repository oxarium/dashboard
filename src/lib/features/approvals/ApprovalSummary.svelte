<script lang="ts">
	import type { Approval } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';

	/** Who wants what, where. */
	let { approval, workspace }: { approval: Approval; workspace: string } = $props();
	const r = $derived(approval.resource);
	const production = $derived(r.environment_name === 'production');
</script>

<div class="grid min-w-0 gap-1">
	<p class="flex flex-wrap items-center gap-x-2 gap-y-1">
		<span class="font-medium">
			{approval.action === 'variable.delete'
				? m.approvals_action_delete()
				: m.approvals_action_set()}
		</span>
		<code class="rounded bg-gray-3 px-1.5 font-mono text-[12.5px]">{r.key}</code>
		{#if approval.action === 'variable.set'}
			<span class="text-sm {r.replaces_existing ? 'text-warning-text' : 'text-gray-11'}">
				{r.replaces_existing ? m.approvals_replaces() : m.approvals_new_key()}
			</span>
		{/if}
	</p>
	<p class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-gray-11">
		<ActorLabel actor={approval.requested_by} />
		<span aria-hidden="true">·</span>
		<a class="hover:text-foreground hover:underline" href={to.project(workspace, r.project_id)}>
			{r.project_name}
		</a>
		<span aria-hidden="true">/</span>
		<a
			class="font-mono text-[12.5px] hover:underline {production
				? 'text-warning-text'
				: 'hover:text-foreground'}"
			href={to.variables(workspace, r.project_id, r.environment_name)}
		>
			{r.environment_name}
		</a>
		<span aria-hidden="true">·</span>
		<RelativeTime iso={approval.requested_at} />
	</p>
	{#if approval.reason}
		<!-- The requester's own words (X-Change-Reason); plain text, informational only. -->
		<p class="text-sm break-words">
			<span class="text-gray-11">{m.change_reason()}:</span>
			{approval.reason}
		</p>
	{/if}
</div>
