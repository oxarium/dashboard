<script lang="ts">
	import { hasCode } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import {
		confirmRecoveryKey,
		instanceKeys,
		keyUnconfirmed,
		RECOVERY_KEY_COMMAND,
		type InstanceBackups
	} from './backups';

	/**
	 * The key that opens the backups. The console cannot read it: it shows the key's id and, until
	 * an operator said it is kept safe, asks so with the command that shows the key. The installer
	 * made the key; a server without a bucket learns its id only with the first backup, so until
	 * then the command stands alone (nothing to confirm yet). One that keeps the backups itself has
	 * no such card: its key lies beside what it opens.
	 */
	let { backups }: { backups: InstanceBackups } = $props();

	const key = $derived(backups.recovery_key);
	let busy = $state(false);

	async function confirm() {
		if (!key.id) return;
		busy = true;
		try {
			await confirmRecoveryKey(key.id);
			toast.success(m.recovery_key_confirmed_toast());
		} catch (error) {
			// A new key was made meanwhile: it is asked about again.
			if (hasCode(error, 'conflict')) toast.message(m.recovery_key_conflict());
			else toastFailure(error);
		} finally {
			busy = false;
			await queryClient.invalidateQueries({ queryKey: instanceKeys.backups });
		}
	}
</script>

{#snippet command()}
	<div class="flex items-center gap-2 rounded-md border border-line bg-gray-2 py-1 pr-1 pl-3">
		<code class="min-w-0 flex-1 font-mono text-[13px] [overflow-wrap:anywhere]">
			{RECOVERY_KEY_COMMAND}
		</code>
		<CopyButton value={RECOVERY_KEY_COMMAND} variant="ghost" size="icon-sm" />
	</div>
{/snippet}

<Card title={m.recovery_key_title()} flush class="min-w-0">
	<ul class="rows" data-testid="recovery-key">
		<li class="row gap-3">
			<span class="flex-1 text-gray-11">{m.recovery_key_id()}</span>
			{#if key.id}
				<code class="font-mono text-[13px]">{key.id}</code>
			{:else}
				<span class="text-gray-11">{m.recovery_key_none()}</span>
			{/if}
		</li>
		{#if !key.id}
			<li class="px-5 py-4" data-testid="recovery-key-command">{@render command()}</li>
		{:else if keyUnconfirmed(backups)}
			<li class="grid gap-3 px-5 py-4" data-testid="recovery-key-question">
				<p class="font-medium">{m.recovery_key_question()}</p>
				{@render command()}
				<div>
					<Button disabled={busy} onclick={confirm}>
						{busy ? m.state_working() : m.recovery_key_confirm()}
					</Button>
				</div>
			</li>
		{:else if key.confirmed_at && key.confirmed_by}
			<li class="row text-[13px] text-gray-11" data-testid="recovery-key-confirmed">
				<span class="min-w-0 truncate">
					{m.recovery_key_confirmed({ who: key.confirmed_by })} ·
					<RelativeTime iso={key.confirmed_at} />
				</span>
			</li>
		{/if}
	</ul>
</Card>
