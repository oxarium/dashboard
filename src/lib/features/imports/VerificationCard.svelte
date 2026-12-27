<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import OctagonXIcon from '@lucide/svelte/icons/octagon-x';
	import type { ImportReport } from './api';
	import { checkDetail, checkName, checkView } from './status';

	/** Passed or failed, then each check in the server's words. */
	let { verification }: { verification: NonNullable<ImportReport['verification']> } = $props();
	const passed = $derived(verification.passed === true);
</script>

<Card
	title={m.import_verification()}
	note={passed ? m.import_verification_passed_note() : m.import_verification_failed_note()}
	flush
>
	{#snippet actions()}
		<span
			class={cn(
				'inline-flex items-center gap-1.5 text-sm font-medium',
				passed ? 'text-success-text' : 'text-danger-text'
			)}
		>
			{#if passed}
				<CircleCheckIcon class="size-4" aria-hidden="true" />
				{m.import_verification_passed()}
			{:else}
				<OctagonXIcon class="size-4" aria-hidden="true" />
				{m.import_verification_failed()}
			{/if}
		</span>
	{/snippet}
	<ul class="rows" aria-label={m.import_checks()}>
		{#each verification.checks ?? [] as check, i (i)}
			{@const [first, rest] = checkDetail(check.detail)}
			<li class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-5 py-3 text-sm">
				<span class="w-36 shrink-0 font-medium">{checkName(check.name)}</span>
				<StatusBadge view={checkView(check.status)} class="w-24 shrink-0" />
				{#if rest}
					<details class="min-w-0 flex-1 text-gray-11">
						<summary class="cursor-pointer">{first}</summary>
						<p class="pt-1.5 break-words">{rest}</p>
					</details>
				{:else}
					<span class="min-w-0 flex-1 text-gray-11">{first}</span>
				{/if}
			</li>
		{/each}
	</ul>
</Card>
