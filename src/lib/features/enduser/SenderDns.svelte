<script lang="ts">
	import { notOnServer } from '#lib/api/errors.js';
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { senderDnsQuery, type SenderDnsCheck } from './api';

	/**
	 * The two DNS records that keep the sender's mail out of spam, as DNS answers now (EM-02).
	 * What was found is the domain owner's text: shown as text, never as markup.
	 */
	let { workspaceId, from }: { workspaceId: string; from: string | null } = $props();

	const dns = createQuery(() => senderDnsQuery(workspaceId, from));
	const checks = $derived(
		(
			[
				['SPF', dns.data?.spf],
				['DMARC', dns.data?.dmarc]
			] as const
		).flatMap(([kind, check]) => (check ? [{ kind, check }] : []))
	);

	/** A check that fails (too many, no connection) says so and leaves the last answer in place. */
	async function check() {
		const { error } = await dns.refetch();
		if (error) toastFailure(error);
	}

	const STATUS: Record<SenderDnsCheck['status'], { label: () => string; dot: string }> = {
		ok: { label: m.sender_dns_ok, dot: 'dot text-moss' },
		missing: { label: m.sender_dns_missing, dot: 'dot text-amber' },
		invalid: { label: m.sender_dns_invalid, dot: 'dot text-amber' },
		unknown: { label: m.sender_dns_unknown, dot: 'dot dot-hollow text-gray-9' }
	};
</script>

<!-- Its own card: what DNS says about the saved sender, apart from the form that changes it. -->
{#if dns.isError && !dns.data && !notOnServer(dns.error)}
	<Card title={m.sender_dns_title()}>
		<QueryError error={dns.error} retry={() => dns.refetch()} />
	</Card>
{:else if dns.data?.domain && checks.length > 0}
	<Card title={m.sender_dns_title()} flush>
		{#snippet actions()}
			<Button variant="outline" size="sm" disabled={dns.isFetching} onclick={check}>
				{dns.isFetching ? m.state_working() : m.sender_dns_check()}
			</Button>
		{/snippet}
		<ul
			class="rows text-[13px]"
			data-testid="sender-dns"
			aria-label={m.sender_dns_label({ domain: dns.data.domain })}
		>
			{#each checks as { kind, check } (kind)}
				{@const status = STATUS[check.status]}
				<li class="row flex-wrap gap-y-0.5 py-1.5" data-status={check.status}>
					<span class="w-16 shrink-0 font-mono font-medium">{kind}</span>
					<span class="flex min-w-0 flex-1 items-center gap-0.5">
						<span class="truncate font-mono">{check.name}</span>
						<CopyButton value={check.name} variant="ghost" size="icon-sm" />
					</span>
					<span class="inline-flex items-center gap-2 whitespace-nowrap">
						<span class={status.dot} aria-hidden="true"></span>
						{status.label()}
					</span>
					{#each check.records as record, i (i)}
						<span class="flex w-full min-w-0 items-start gap-0.5 pl-20 text-gray-11">
							<span class="min-w-0 py-1 font-mono break-all">{record}</span>
							<CopyButton value={record} variant="ghost" size="icon-sm" />
						</span>
					{/each}
				</li>
			{/each}
		</ul>
	</Card>
{/if}
