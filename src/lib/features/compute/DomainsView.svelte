<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { notOnServer } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { now } from '#lib/components/common/now.svelte.js';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { shortDate, timeOfDay, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import AddDomainDialog from './AddDomainDialog.svelte';
	import {
		computeKeys,
		domainsQuery,
		removeDomain,
		servicesQuery,
		verifyDomain,
		type Domain
	} from './api';
	import { domainProblem, domainStatusView, needsRecords, refusedByCa, retryAt } from './status';

	/** Addresses of the environment: the generated ones and the customer's own domains. */
	let { environmentId, adding = $bindable(false) }: { environmentId: string; adding?: boolean } =
		$props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	// Own domains need a certificate issuer on the server (`domains` in `Meta.features`).
	const offered = $derived(shell.has('domains'));
	const domains = createQuery(() => ({ ...domainsQuery(environmentId), enabled: offered }));
	const services = createQuery(() => servicesQuery(environmentId));
	const targets = $derived((services.data ?? []).filter((s) => s.url));
	const serviceName = (id: string) =>
		services.data?.find((s) => s.service_id === id)?.service_name ?? '';
	// Own domains first: they are the ones that need attention.
	const list = $derived(
		[...(domains.data ?? [])].sort(
			(a, b) => Number(a.kind === 'default') - Number(b.kind === 'default')
		)
	);

	let removing = $state<Domain | null>(null);
	let confirmOpen = $state(false);
	let checking = $state<string | null>(null);

	async function check(domain: Domain) {
		checking = domain.id;
		try {
			const updated = await verifyDomain(domain.id);
			queryClient.setQueryData<Domain[]>(computeKeys.domains(environmentId), (current) =>
				current?.map((d) => (d.id === updated.id ? updated : d))
			);
		} catch (error) {
			toastFailure(error);
		} finally {
			checking = null;
		}
	}

	async function remove() {
		const domain = removing;
		if (!domain) return;
		await removeDomain(domain.id);
		queryClient.setQueryData<Domain[]>(computeKeys.domains(environmentId), (current) =>
			current?.filter((d) => d.id !== domain.id)
		);
		toast.success(m.compute_domain_removed({ hostname: domain.hostname }));
	}
</script>

<Card
	title={m.compute_tab_domains()}
	count={list.length ? formatNumber(list.length) : undefined}
	flush
>
	{#if !offered || notOnServer(domains.error)}
		<div class="px-5 py-2">
			<EmptyState title={m.pillar_unavailable({ name: m.compute_tab_domains() })} />
		</div>
	{:else if domains.isPending}
		<div class="px-5"><RowsSkeleton rows={3} columns={3} /></div>
	{:else if domains.isError}
		<div class="p-5"><QueryError error={domains.error} retry={() => domains.refetch()} /></div>
	{:else if list.length === 0}
		<div class="px-5 py-2"><EmptyState title={m.compute_domain_empty_services()} /></div>
	{:else}
		<ul class="rows" aria-label={m.compute_tab_domains()}>
			{#each list as domain (domain.id)}
				{@const problem = domainProblem(domain.status_message)}
				{@const refused = refusedByCa(domain)}
				{@const wait = retryAt(domain, now.current)}
				<!-- The certificate of a generated address is the platform's to keep; one's own domain shows its date. -->
				{@const expires =
					domain.kind === 'custom' && domain.status === 'active'
						? domain.certificate_expires_at
						: null}
				<li class="row flex-wrap gap-y-1 py-1.5 text-[13px]">
					<a
						href="https://{domain.hostname}"
						target="_blank"
						rel="noreferrer"
						class="min-w-0 truncate rounded-sm font-mono font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					>
						{domain.hostname}
					</a>
					<span class="font-mono text-gray-11">→ {serviceName(domain.service_id)}</span>
					{#if domain.kind === 'default'}
						<span class="text-gray-11">{m.compute_domain_default()}</span>
					{/if}
					{#if expires}
						{@const date = shortDate(expires)}
						<span class="text-gray-11" data-testid="certificate">
							{Date.parse(expires) > now.current
								? m.compute_domain_certificate({ date })
								: m.compute_domain_certificate_expired({ date })}
						</span>
					{/if}
					<StatusBadge hang view={domainStatusView(domain.status)} class="ml-auto" />
					{#if admin && domain.kind === 'custom'}
						<Button
							variant="ghost"
							size="icon-sm"
							class="-mr-1.5"
							aria-label={m.compute_domain_remove_named({ hostname: domain.hostname })}
							onclick={() => {
								removing = domain;
								confirmOpen = true;
							}}
						>
							<Trash2Icon aria-hidden="true" />
						</Button>
					{:else}
						<span class="w-6 shrink-0"></span>
					{/if}
					{#if problem}
						<!-- The mark says it failed; the line says why, and for a refusal when to try again. -->
						<p class="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
							<span>
								{problem}
								{#if wait}{m.compute_domain_retry_at({ time: timeOfDay(wait) })}{/if}
							</span>
							{#if refused && !wait}
								<Button
									variant="outline"
									size="sm"
									disabled={checking === domain.id}
									onclick={() => check(domain)}
								>
									{checking === domain.id ? m.state_working() : m.action_retry()}
								</Button>
							{/if}
						</p>
					{/if}
					{#if needsRecords(domain) && domain.dns_records.length > 0}
						<div class="grid w-full gap-1 pt-1 pb-2">
							<p class="text-gray-11">{m.compute_domain_records()}</p>
							<ul>
								{#each domain.dns_records as record, i (i)}
									<li class="flex flex-wrap items-center gap-x-4 py-0.5">
										<span class="w-14 shrink-0 font-mono font-medium">{record.type}</span>
										<span class="flex min-w-0 items-center gap-0.5 sm:w-80">
											<span class="truncate font-mono">{record.name}</span>
											<CopyButton value={record.name} variant="ghost" size="icon-sm" />
										</span>
										<span class="flex min-w-0 flex-1 items-center gap-0.5">
											<span class="truncate font-mono">{record.value}</span>
											<CopyButton value={record.value} variant="ghost" size="icon-sm" />
										</span>
										<span
											class="inline-flex items-center gap-2 whitespace-nowrap {record.found
												? ''
												: 'text-gray-11'}"
										>
											<span
												class="dot {record.found ? 'text-moss' : 'dot-hollow text-gray-9'}"
												aria-hidden="true"
											></span>
											{record.found
												? m.compute_domain_record_found()
												: m.compute_domain_record_missing()}
										</span>
									</li>
								{/each}
							</ul>
							<div class="flex items-center gap-3 pt-1">
								<Button
									variant="outline"
									size="sm"
									disabled={checking === domain.id}
									onclick={() => check(domain)}
								>
									{checking === domain.id ? m.state_working() : m.compute_domain_check()}
								</Button>
								{#if domain.checked_at}
									<span class="text-gray-11">
										{m.compute_domain_checked()}
										<RelativeTime iso={domain.checked_at} />
									</span>
								{/if}
							</div>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</Card>

<AddDomainDialog bind:open={adding} {environmentId} services={targets} />
<ConfirmDialog
	bind:open={confirmOpen}
	title={m.compute_domain_remove_title({ hostname: removing?.hostname ?? '' })}
	description={m.compute_domain_remove_body({
		service: removing ? serviceName(removing.service_id) : ''
	})}
	confirmLabel={m.action_remove()}
	onConfirm={remove}
/>
