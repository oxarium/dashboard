<script lang="ts">
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import OctagonXIcon from '@lucide/svelte/icons/octagon-x';
	import type { ImportReport } from './api';
	import { checkName, checkView } from './status';

	/** Passed or failed, then each check in the server's words. */
	let { verification }: { verification: NonNullable<ImportReport['verification']> } = $props();
	const passed = $derived(verification.passed === true);
</script>

<section aria-labelledby="import-verification" class="grid gap-3 card p-4">
	<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
		<h2 id="import-verification" class="text-base font-semibold">{m.import_verification()}</h2>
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
	</div>
	<p class="max-w-prose text-sm text-gray-11">
		{passed ? m.import_verification_passed_note() : m.import_verification_failed_note()}
	</p>
	<ul class="divide-y divide-line rounded-lg border border-line" aria-label={m.import_checks()}>
		{#each verification.checks ?? [] as check (check.name)}
			<li class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-sm">
				<span class="w-36 shrink-0 font-medium">{checkName(check.name)}</span>
				<StatusBadge view={checkView(check.status)} class="w-24 shrink-0" />
				<span class="min-w-0 flex-1 text-gray-11">{check.detail}</span>
			</li>
		{/each}
	</ul>
</section>
