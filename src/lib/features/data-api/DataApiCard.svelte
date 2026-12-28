<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		dataApiKeys,
		dataApiQuery,
		hasLimits,
		updateDataApi,
		type DataApi,
		type DataApiUpdate
	} from './api';
	import EnableDialog from './EnableDialog.svelte';
	import { ENV_STATE } from './labels';
	import { LIMITS, limitText } from './limits';
	import LimitsDialog from './LimitsDialog.svelte';
	import { realtimeQuestion, type RealtimeChange } from './realtime';

	/**
	 * One switch for the project's Data API, every environment at once. Off: what switching on would
	 * open is shown before anything changes. On: where each environment answers and the key an app
	 * passes with it.
	 */
	let { projectId, admin }: { projectId: string; admin: boolean } = $props();

	const api = createQuery(() => dataApiQuery(projectId));
	let enableOpen = $state(false);
	let offOpen = $state(false);
	let obeyOpen = $state(false);
	let limitsOpen = $state(false);
	let realtimeOpen = $state(false);
	/** What the question about realtime is for; it stays the same while its dialog closes. */
	let asked = $state<RealtimeChange>({ realtime: true });
	const question = $derived(realtimeQuestion(asked, api.data?.realtime_private_only === true));
	let saving = $state<keyof DataApiUpdate>();

	function settled(next: DataApi) {
		queryClient.setQueryData(dataApiKeys.all(projectId), next);
		// What is open, and the findings, follow the switch and the options.
		void queryClient.invalidateQueries({ queryKey: dataApiKeys.all(projectId) });
	}
	/** Every change of realtime asks first: it opens channels to everybody, or ends open ones. */
	function askRealtime(change: RealtimeChange) {
		asked = change;
		realtimeOpen = true;
	}
	async function set(change: Partial<DataApiUpdate>) {
		if (!api.data) return;
		saving = Object.keys(change)[0] as keyof DataApiUpdate;
		try {
			settled(await updateDataApi(projectId, api.data, change));
			toast.success(m.data_api_saved());
		} catch (error) {
			toastFailure(error);
		} finally {
			saving = undefined;
		}
	}
</script>

<Card title={m.data_api()} flush>
	{#snippet actions()}
		{#if api.data && !api.data.enabled}
			<!-- One group: the header spreads its children apart. -->
			<div class="flex items-center gap-3">
				<span
					class="inline-flex items-center gap-2 text-sm text-gray-11"
					data-testid="data-api-state"
				>
					<span class="dot dot-hollow text-gray-9" aria-hidden="true"></span>
					{m.data_api_state_off()}
				</span>
				{#if admin}
					<Button size="sm" data-testid="data-api-turn-on" onclick={() => (enableOpen = true)}>
						{m.data_api_turn_on()}
					</Button>
				{/if}
			</div>
		{/if}
	{/snippet}
	{#if api.isPending}
		<RowsSkeleton rows={3} columns={3} />
	{:else if api.isError}
		<div class="p-5"><QueryError error={api.error} retry={() => api.refetch()} /></div>
	{:else if api.data}
		{@const data = api.data}
		{#if !data.enabled}
			<p class="row py-3 text-sm text-gray-11">{m.data_api_off()}</p>
		{:else}
			<!-- Fixed columns: a long address shortens with "…" instead of widening the card. -->
			<Table.Root class="table-fixed">
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head class="w-32">{m.data_api_col_environment()}</Table.Head>
						<Table.Head class="sm:w-32">{m.field_status()}</Table.Head>
						<Table.Head class="w-16 sm:w-auto">{m.data_api_col_url()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each data.environments as env (env.environment_id)}
						{@const envState = ENV_STATE[env.state]}
						<Table.Row data-testid="data-api-env-{env.name}">
							<Table.Cell class="truncate font-medium" title={env.name}>{env.name}</Table.Cell>
							<Table.Cell class="max-sm:whitespace-normal">
								<span class="inline-flex items-center gap-2 whitespace-nowrap">
									<span class={envState.dot} aria-hidden="true"></span>
									{envState.label()}
								</span>
								{#if env.state_reason}
									<span class="block text-[12.5px] text-gray-11 sm:hidden">{env.state_reason}</span>
								{/if}
							</Table.Cell>
							<Table.Cell>
								{#if env.url}
									<span class="flex min-w-0 items-center gap-1">
										<!-- On a phone there is no room for an address: the button copies it. -->
										<span
											class="min-w-0 truncate font-mono text-[13px] max-sm:hidden"
											title={env.url}
										>
											{env.url}
										</span>
										<CopyButton
											value={env.url}
											label="{m.action_copy()}: {env.name}"
											variant="ghost"
											size="icon-sm"
										/>
									</span>
								{:else}
									<span class="text-gray-11">—</span>
								{/if}
								<!-- Why the state is what it is (failed, a change not applied yet, a sleeping
								     database): one line in the wide column, not wrapped under the state (a phone
								     has no wide column). -->
								{#if env.state_reason}
									<span
										class="block truncate text-[12.5px] text-gray-11 max-sm:hidden"
										title={env.state_reason}
										data-testid="data-api-env-reason"
									>
										{env.state_reason}
									</span>
								{/if}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
			<dl class="rows border-t border-line text-sm">
				<div class="row gap-3">
					<dt class="w-44 shrink-0 text-gray-11">{m.enduser_publishable_key()}</dt>
					<dd class="flex min-w-0 flex-1 items-center gap-1">
						<span class="min-w-0 truncate font-mono text-[13px]">{data.publishable_key}</span>
						<CopyButton
							value={data.publishable_key}
							label="{m.action_copy()}: {m.enduser_publishable_key()}"
							variant="ghost"
							size="icon-sm"
						/>
					</dd>
				</div>
				<div class="row gap-3">
					<dt class="w-44 shrink-0 text-gray-11">{m.data_api_schemas()}</dt>
					<dd class="min-w-0 flex-1 font-mono text-[13px]">{data.schemas.join(', ')}</dd>
				</div>
				{#if hasLimits(data)}
					<!-- On a phone the four stand below their name and the button. -->
					<div
						class="row gap-3 py-1.5 max-sm:flex-wrap max-sm:gap-y-1"
						data-testid="data-api-limits"
					>
						<dt class="w-44 shrink-0 text-gray-11 max-sm:flex-1">{m.data_api_limits()}</dt>
						<dd
							class="flex min-w-0 flex-1 flex-wrap gap-x-4 tabular-nums max-sm:order-last max-sm:basis-full"
						>
							<span class="whitespace-nowrap">
								<span class="text-gray-11">{m.data_api_rows()}</span>
								{formatNumber(data.max_rows)}
							</span>
							{#each LIMITS as { field, label } (field)}
								<span class="whitespace-nowrap">
									<span class="text-gray-11">{label()}</span>
									{limitText(data[field])}
								</span>
							{/each}
						</dd>
						{#if admin}
							<dd>
								<Button variant="outline" size="sm" onclick={() => (limitsOpen = true)}>
									{m.action_edit()}<span class="sr-only"> {m.data_api_limits()}</span>
								</Button>
							</dd>
						{/if}
					</div>
				{:else}
					<div class="row gap-3">
						<dt class="w-44 shrink-0 text-gray-11">{m.data_api_max_rows()}</dt>
						<dd class="min-w-0 flex-1 tabular-nums">{formatNumber(data.max_rows)}</dd>
					</div>
				{/if}
				<div class="row gap-3">
					<dt id="data-api-auto-rls" class="flex-1 text-gray-11">{m.data_api_auto_rls()}</dt>
					<dd>
						<Switch
							checked={data.auto_rls}
							labelledby="data-api-auto-rls"
							disabled={!admin || saving !== undefined}
							onchange={(next) => set({ auto_rls: next })}
						/>
					</dd>
				</div>
				<div class="row gap-3">
					<dt id="data-api-anon-count" class="flex-1 text-gray-11">{m.data_api_anon_count()}</dt>
					<dd>
						<Switch
							checked={data.anon_exact_count}
							labelledby="data-api-anon-count"
							disabled={!admin || saving !== undefined}
							onchange={(next) => set({ anon_exact_count: next })}
						/>
					</dd>
				</div>
				<div class="row gap-3">
					<dt id="data-api-server-bypass" class="flex-1 text-gray-11">
						{m.data_api_server_bypass()}
					</dt>
					<dd>
						<!-- Skipping opens rows to the app's server (the API layer asks for a recent sign-in);
						     obeying can empty the app's pages, so it asks first. -->
						<Switch
							checked={data.server_bypasses_rls === true}
							labelledby="data-api-server-bypass"
							disabled={!admin || saving !== undefined}
							onchange={(next) => (next ? set({ server_bypasses_rls: true }) : (obeyOpen = true))}
						/>
					</dd>
				</div>
				{#if data.realtime !== undefined}
					<div class="row gap-3">
						<dt id="data-api-realtime" class="flex-1 text-gray-11">{m.data_api_realtime()}</dt>
						<dd>
							<Switch
								checked={data.realtime}
								labelledby="data-api-realtime"
								disabled={!admin || saving !== undefined}
								onchange={(next) => askRealtime({ realtime: next })}
							/>
						</dd>
					</div>
				{/if}
				{#if data.realtime && data.realtime_private_only !== undefined}
					<div class="row gap-3">
						<dt id="data-api-private-only" class="flex-1 text-gray-11">
							{m.data_api_private_only()}
						</dt>
						<dd>
							<Switch
								checked={data.realtime_private_only}
								labelledby="data-api-private-only"
								disabled={!admin || saving !== undefined}
								onchange={(next) => askRealtime({ realtime_private_only: next })}
							/>
						</dd>
					</div>
				{/if}
				{#if admin}
					<div class="row gap-3">
						<dt class="flex-1 text-gray-11">
							{data.enabled_by
								? m.data_api_on_since({ name: data.enabled_by.name })
								: m.data_api_state_on()}
						</dt>
						<dd>
							<Button variant="outline" size="sm" onclick={() => (offOpen = true)}>
								{m.data_api_turn_off()}
							</Button>
						</dd>
					</div>
				{/if}
			</dl>
		{/if}
	{/if}
</Card>

{#if api.data && !api.data.enabled}
	<EnableDialog bind:open={enableOpen} {projectId} api={api.data} onenabled={settled} />
{/if}
{#if api.data && hasLimits(api.data)}
	<LimitsDialog bind:open={limitsOpen} {projectId} api={api.data} onsaved={settled} />
{/if}
<ConfirmDialog
	bind:open={offOpen}
	title={m.data_api_turn_off_title()}
	description={m.data_api_turn_off_body()}
	confirmLabel={m.data_api_turn_off()}
	onConfirm={async () => {
		if (!api.data) return;
		settled(await updateDataApi(projectId, api.data, { enabled: false }));
		toast.success(m.data_api_turned_off());
	}}
/>
<ConfirmDialog
	bind:open={realtimeOpen}
	tone={question.ends ? 'danger' : 'default'}
	title={question.title}
	description={question.body}
	confirmLabel={question.confirm}
	onConfirm={async () => {
		if (!api.data) return;
		settled(await updateDataApi(projectId, api.data, asked));
		toast.success(m.data_api_saved());
	}}
/>
<ConfirmDialog
	bind:open={obeyOpen}
	title={m.data_api_server_obey_title()}
	description={m.data_api_server_obey_body()}
	confirmLabel={m.data_api_server_obey()}
	onConfirm={async () => {
		if (!api.data) return;
		settled(await updateDataApi(projectId, api.data, { server_bypasses_rls: false }));
		toast.success(m.data_api_saved());
	}}
/>
