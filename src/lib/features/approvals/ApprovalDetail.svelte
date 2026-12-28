<script lang="ts">
	import type { components } from '#lib/api/schema-draft.js';
	import type { Approval } from '#lib/api/types.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { approvalQuery } from './api';
	import { hasMore } from './actions';
	import { commandLine, visible } from './command';

	/**
	 * What will happen when it is approved, from the server: plain text, and all of it, for this is
	 * what is approved. A command, a statement and what a deployment brings stand in full only in
	 * the answer for the one approval; a list has their beginning, which says that it is one.
	 */
	let { approval, class: className = '' }: { approval: Approval; class?: string } = $props();

	/** Every setting of the Data API as it was asked for, where the text has no room for them. */
	const dataApi = $derived(
		(approval.resource as components['schemas']['Approval']['resource']).data_api ?? null
	);
	const long = $derived(approval.status === 'pending' && hasMore(approval));
	const one = createQuery(() => ({ ...approvalQuery(approval.id), enabled: long }));
	const whole = $derived(long ? one.data?.resource : undefined);
	const exec = $derived(whole?.exec ?? null);
	const FACTS = 'mt-2 grid grid-cols-[fit-content(55%)_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13px]';
	const onOff = (on: boolean) => (on ? m.data_api_state_on() : m.data_api_state_off());
	const text = $derived(
		visible(
			exec
				? commandLine(exec.command)
				: (whole?.sql ?? whole?.detail ?? approval.resource.detail ?? '')
		)
	);
</script>

{#if text}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrolling region takes the keyboard) -->
	<pre
		class={cn(
			'max-h-80 overflow-y-auto rounded-md font-mono break-words whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-ring',
			className
		)}
		tabindex="0"
		role="group"
		aria-label={m.approvals_detail()}
		data-testid="approval-detail">{text}</pre>
{/if}
{#if exec && (exec.env.length > 0 || exec.stdin_bytes !== null)}
	<dl class={FACTS}>
		{#if exec.env.length > 0}
			<dt class="text-gray-11">{m.approvals_exec_env()}</dt>
			<dd class="font-mono break-words">{exec.env.join(', ')}</dd>
		{/if}
		{#if exec.stdin_bytes !== null}
			<dt class="text-gray-11">{m.approvals_exec_input()}</dt>
			<dd>{m.approvals_exec_input_unseen({ size: bytes(exec.stdin_bytes) })}</dd>
		{/if}
	</dl>
{:else if dataApi?.enabled}
	<dl class={FACTS}>
		<dt class="text-gray-11">{m.data_api_schemas()}</dt>
		<dd class="font-mono break-words">{dataApi.schemas.join(', ')}</dd>
		<dt class="text-gray-11">{m.data_api_auto_rls()}</dt>
		<dd>{onOff(dataApi.auto_rls)}</dd>
		{#if dataApi.server_bypasses_rls !== null}
			<dt class="text-gray-11">{m.data_api_server_bypass()}</dt>
			<dd>{onOff(dataApi.server_bypasses_rls)}</dd>
		{/if}
		<dt class="text-gray-11">{m.data_api_max_rows()}</dt>
		<dd class="tabular-nums">{formatNumber(dataApi.max_rows)}</dd>
		<dt class="text-gray-11">{m.data_api_anon_count()}</dt>
		<dd>{onOff(dataApi.anon_exact_count)}</dd>
		<dt class="text-gray-11">{m.data_api_time_limits()}</dt>
		<dd>
			{m.data_api_time_limits_each({
				anon: formatNumber(dataApi.anon_timeout_ms / 1000),
				user: formatNumber(dataApi.user_timeout_ms / 1000),
				server: formatNumber(dataApi.server_timeout_ms / 1000)
			})}
		</dd>
	</dl>
{/if}
{#if long && one.isError}
	<QueryError error={one.error} retry={() => one.refetch()} />
{/if}
