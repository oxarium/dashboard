<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { domainsQuery } from '#lib/features/compute/api.js';
	import { domainStatusView } from '#lib/features/compute/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';
	import { createQuery } from '@tanstack/svelte-query';

	/** Where the app answers: each address with its state, a copy button, and the Domains tab. */
	let {
		environmentId,
		domains
	}: {
		environmentId: string;
		domains: ResolvedPathname;
	} = $props();

	const query = createQuery(() => domainsQuery(environmentId));
	const list = $derived(query.data ?? []);
</script>

{#if list.length > 0}
	<Card title={m.compute_tab_domains()} count={formatNumber(list.length)} flush>
		{#snippet actions()}
			<a
				href={domains}
				class="rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
			>
				{m.overview_next_open()}
			</a>
		{/snippet}
		<ul class="rows" data-testid="today-domains">
			{#each list.slice(0, 5) as domain (domain.id)}
				<li class="row min-h-10 gap-3 text-[13px]">
					<!-- A long address breaks after a dot rather than losing its end. -->
					<code class="min-w-0 flex-1 py-2 font-mono [text-wrap:balance] [overflow-wrap:anywhere]">
						{#each domain.hostname.split('.') as label, i (i)}{#if i > 0}.<wbr />{/if}{label}{/each}
					</code>
					<StatusBadge view={domainStatusView(domain.status)} class="shrink-0" />
					<CopyButton value={`https://${domain.hostname}`} variant="ghost" size="icon-sm" />
				</li>
			{/each}
		</ul>
	</Card>
{/if}
