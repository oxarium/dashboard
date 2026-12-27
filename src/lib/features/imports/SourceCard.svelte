<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { dateTime, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { eraseSource, importKeys, type SourceLooks } from './api';
	import { sourceEnded } from './status';

	/**
	 * The connection to Supabase that a completed import still has: until when, what it was good for
	 * so far, and the way to end it now.
	 */
	let { importId, looks, canErase }: { importId: string; looks: SourceLooks; canErase: boolean } =
		$props();

	let eraseOpen = $state(false);
	async function erase() {
		await eraseSource(importId);
		toast.success(m.import_source_erased_toast());
		await queryClient.invalidateQueries({ queryKey: importKeys.detail(importId) });
	}
</script>

{#snippet row(name: string, value: string, iso?: string)}
	<dt class="text-gray-11">{name}</dt>
	<dd class="tabular-nums">
		{value}
		{#if iso}<span class="text-gray-11">(<RelativeTime {iso} />)</span>{/if}
	</dd>
{/snippet}

<Card title={m.import_source()} note={looks.source_kept_until ? m.import_source_note() : undefined}>
	{#snippet actions()}
		{#if looks.source_kept_until && canErase}
			<Button variant="outline" size="sm" onclick={() => (eraseOpen = true)}>
				{m.import_source_erase()}
			</Button>
		{/if}
	{/snippet}
	<dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
		{#if looks.source_kept_until}
			{@render row(
				m.import_source_kept(),
				dateTime(looks.source_kept_until),
				looks.source_kept_until
			)}
			{#if looks.silent_since}
				{@render row(m.import_source_silent(), dateTime(looks.silent_since), looks.silent_since)}
			{/if}
		{:else if looks.source_erased_at}
			{@render row(
				m.import_source_erased(),
				[dateTime(looks.source_erased_at), sourceEnded(looks.ended_by)].filter(Boolean).join(', ')
			)}
		{/if}
		{@render row(m.import_source_renewed(), formatNumber(looks.renewed))}
		{@render row(m.import_source_ended(), formatNumber(looks.ended))}
	</dl>
</Card>

<ConfirmDialog
	bind:open={eraseOpen}
	title={m.import_source_erase_title()}
	description={m.import_source_erase_description()}
	confirmLabel={m.import_source_erase()}
	onConfirm={erase}
/>
