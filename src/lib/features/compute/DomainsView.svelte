<script lang="ts">
	import { describeError, notOnServer } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CircleDashedIcon from '@lucide/svelte/icons/circle-dashed';
	import GlobeIcon from '@lucide/svelte/icons/globe';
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
	import { domainProblem, domainStatusView } from './status';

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
			toast.error(describeError(error));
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

{#if !offered || notOnServer(domains.error)}
	<EmptyState title={m.pillar_unavailable({ name: m.compute_tab_domains() })} icon={GlobeIcon} />
{:else if domains.isPending}
	<RowsSkeleton rows={3} columns={3} />
{:else if domains.isError}
	<QueryError error={domains.error} retry={() => domains.refetch()} />
{:else if list.length === 0}
	<EmptyState title={m.compute_domain_empty_services()} icon={GlobeIcon} />
{:else}
	<ul class="divide-y divide-line overflow-hidden card" aria-label={m.compute_tab_domains()}>
		{#each list as domain (domain.id)}
			{@const problem = domainProblem(domain.status_message)}
			{@const pending = domain.kind === 'custom' && domain.status !== 'active'}
			<li class="grid gap-3 px-4 py-3">
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
					<a
						href="https://{domain.hostname}"
						target="_blank"
						rel="noreferrer"
						class="min-w-0 truncate rounded font-mono text-[13px] font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					>
						{domain.hostname}
					</a>
					{#if domain.kind === 'default'}
						<span class="rounded-md bg-gray-3 px-1.5 py-0.5 text-[11px] font-medium text-gray-11">
							{m.compute_domain_default()}
						</span>
					{/if}
					<span class="font-mono text-[12.5px] text-gray-11">
						→ {serviceName(domain.service_id)}
					</span>
					<StatusBadge view={domainStatusView(domain.status)} class="ml-auto" />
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
					{/if}
				</div>
				{#if problem}
					<p class="text-sm text-danger-text">{problem}</p>
				{/if}
				{#if pending && domain.dns_records.length > 0}
					<div class="grid gap-2 rounded-xl well p-3">
						<p class="text-[13px] font-medium">{m.compute_domain_records()}</p>
						<ul class="grid gap-2">
							{#each domain.dns_records as record (record.type + record.name)}
								<li
									class="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 card rounded-lg px-3 py-2 text-[12.5px]"
								>
									<span class="row-span-2 font-mono font-semibold">{record.type}</span>
									<span class="flex min-w-0 items-center gap-1">
										<span class="truncate font-mono">{record.name}</span>
										<CopyButton value={record.name} variant="ghost" size="icon-sm" />
									</span>
									<span
										class="row-span-2 inline-flex items-center gap-1 text-xs {record.found
											? 'text-success-text'
											: 'text-gray-11'}"
									>
										{#if record.found}
											<CheckIcon
												class="size-3.5"
												aria-hidden="true"
											/>{m.compute_domain_record_found()}
										{:else}
											<CircleDashedIcon class="size-3.5" aria-hidden="true" />
											{m.compute_domain_record_missing()}
										{/if}
									</span>
									<span class="flex min-w-0 items-center gap-1 text-gray-11">
										<span class="truncate font-mono">{record.value}</span>
										<CopyButton value={record.value} variant="ghost" size="icon-sm" />
									</span>
								</li>
							{/each}
						</ul>
						<div class="flex items-center gap-3">
							<Button
								variant="outline"
								size="sm"
								disabled={checking === domain.id}
								onclick={() => check(domain)}
							>
								{checking === domain.id ? m.state_working() : m.compute_domain_check()}
							</Button>
							{#if domain.checked_at}
								<span class="text-xs text-gray-11">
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
