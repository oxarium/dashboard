<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import type { Workspace } from '#lib/api/types.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { purgeAt, rememberWorkspace, restoreWorkspace } from '#lib/features/workspace/api.js';
	import { shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';

	/**
	 * A workspace pending deletion (leaving.md): on every page of it, when it goes and, for an
	 * owner, the way back. Members can still look and export until then.
	 */
	let { workspace, owner }: { workspace: Workspace; owner: boolean } = $props();

	const when = $derived(purgeAt(workspace));
	let pending = $state(false);

	async function restore() {
		pending = true;
		try {
			rememberWorkspace(await restoreWorkspace(workspace.id));
			toast.success(m.workspace_restored({ name: workspace.name }));
		} catch (error) {
			toast.error(describeError(error));
		} finally {
			pending = false;
		}
	}
</script>

<div
	class="notice mb-6 flex flex-wrap items-center gap-3 text-sm"
	role="status"
	data-testid="workspace-pending-deletion"
>
	<span class="min-w-0 flex-1">
		{m.workspace_pending_deletion_notice({ date: when ? shortDate(when) : '' })}
	</span>
	{#if owner}
		<Button size="sm" variant="outline" disabled={pending} onclick={restore}>
			{m.workspace_restore_action()}
		</Button>
	{/if}
</div>
