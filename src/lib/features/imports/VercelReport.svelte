<script lang="ts">
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { ImportReport } from './api';
	import {
		domainStatus,
		domainTone,
		variableCarried,
		variableNeedsHand,
		variableStatus,
		type Variable
	} from './status';

	/** What came from the Vercel project: variables, domains and the build settings. */
	let { vercel }: { vercel: NonNullable<ImportReport['vercel']> } = $props();

	const variables = $derived(vercel.variables ?? []);
	const carried = $derived(variables.filter(variableCarried));
	const byHand = $derived(variables.filter(variableNeedsHand));
	const left = $derived(variables.filter((v) => !variableCarried(v) && !variableNeedsHand(v)));
	const domains = $derived(vercel.domains ?? []);
	const service = $derived((vercel.service ?? {}) as Record<string, unknown>);
	const builder = $derived(
		((service.config ?? {}) as Record<string, unknown>).builder as string | undefined
	);
	const leftOut = $derived(Array.isArray(service.left_out) ? (service.left_out as string[]) : []);
	const statuses = (v: Variable) => (v.status ?? []).map(variableStatus).join(' · ');
</script>

{#snippet variableList(list: Variable[], label: string)}
	<ul class="divide-y divide-line card" aria-label={label}>
		{#each list as variable (variable.key)}
			<li class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2 text-sm">
				<code class="min-w-0 font-mono text-[13px] break-all">{variable.key}</code>
				<span class="text-[13px] text-gray-11">{statuses(variable)}</span>
			</li>
		{/each}
	</ul>
{/snippet}

<section aria-labelledby="import-variables" class="grid gap-3">
	<h2 id="import-variables" class="text-base font-semibold">{m.import_variables()}</h2>
	{#if variables.length === 0}
		<p class="text-sm text-gray-11">{m.import_variables_none()}</p>
	{/if}
	{#if byHand.length > 0}
		<div class="grid gap-2">
			<h3 class="text-sm font-medium text-warning-text">{m.import_variables_by_hand()}</h3>
			{@render variableList(byHand, m.import_variables_by_hand())}
		</div>
	{/if}
	{#if carried.length > 0}
		<div class="grid gap-2">
			<h3 class="text-sm font-medium">{m.import_variables_carried()}</h3>
			<p class="text-[13px] text-gray-11">{m.import_variables_carried_note()}</p>
			{@render variableList(carried, m.import_variables_carried())}
		</div>
	{/if}
	{#if left.length > 0}
		<div class="grid gap-2">
			<h3 class="text-sm font-medium">{m.import_variables_left()}</h3>
			{@render variableList(left, m.import_variables_left())}
		</div>
	{/if}
	{#if (vercel as { truncated?: boolean }).truncated}
		<p class="text-sm text-gray-11">{m.import_truncated()}</p>
	{/if}
</section>

<section aria-labelledby="import-domains" class="grid gap-3">
	<h2 id="import-domains" class="text-base font-semibold">{m.import_domains()}</h2>
	{#if domains.length === 0}
		<p class="text-sm text-gray-11">{m.import_domains_none()}</p>
	{:else}
		<ul class="divide-y divide-line card" aria-label={m.import_domains()}>
			{#each domains as domain (domain.name)}
				<li class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2 text-sm">
					<code class="min-w-0 font-mono text-[13px] break-all">{domain.name}</code>
					{#if domain.redirect}
						<span class="text-[13px] text-gray-11">
							{m.import_domain_redirect({ target: domain.redirect })}
						</span>
					{/if}
					<StatusBadge
						class="ml-auto whitespace-normal"
						view={{
							label: domainStatus(domain.status ?? ''),
							tone: domainTone(domain.status ?? '')
						}}
					/>
				</li>
			{/each}
		</ul>
		<p class="max-w-prose text-[13px] text-gray-11">{m.import_domains_note()}</p>
	{/if}
</section>

{#if typeof service.status === 'string'}
	<section aria-labelledby="import-service" class="grid gap-2">
		<h2 id="import-service" class="text-base font-semibold">{m.import_service()}</h2>
		<p class="max-w-prose text-sm">
			{#if service.status === 'created'}
				{builder ? m.import_service_created_builder({ builder }) : m.import_service_created()}
			{:else if service.status === 'exists'}
				{m.import_service_exists()}
			{:else if service.status === 'limit'}
				{m.import_service_limit()}
			{:else if service.status === 'compute_disabled'}
				{m.import_service_compute_disabled()}
			{:else}
				{m.import_service_failed()}
			{/if}
		</p>
		{#if leftOut.length > 0}
			<p class="text-[13px] text-gray-11">
				{m.import_service_left_out({ keys: leftOut.join(', ') })}
			</p>
		{/if}
	</section>
{/if}
