<script lang="ts">
	import { page } from '$app/state';
	import { notOnServer } from '#lib/api/errors.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import StorageOff from '#lib/features/instance/StorageOff.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import RadioIcon from '@lucide/svelte/icons/radio';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { createInfiniteQuery, createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import {
		LOG_RANGES,
		logsQuery,
		servicesQuery,
		type LogLine,
		type LogRange,
		type LogStream
	} from './api';
	import LogLines from './LogLines.svelte';
	import { STREAM } from './status';
	import { openTail, type TailState } from './tail';

	/** What the environment's services printed, newest first. */
	let { environmentId }: { environmentId: string } = $props();

	const shell = useShell();
	// Logs can contain what the app prints: developers and up (compute.md, permissions).
	// Logs need object storage on the server (`logs` in `Meta.features`).
	const offered = $derived(shell.has('logs'));
	const allowed = $derived(shell.can('developer') && offered);

	let serviceId = $state('');
	let stream = $state<LogStream | ''>('');
	let range = $state<LogRange>('1h');
	let term = $state('');
	let query = $state('');
	// Search after a pause in typing, not on every key.
	$effect(() => {
		const value = term;
		const timer = setTimeout(() => (query = value), 300);
		return () => clearTimeout(timer);
	});

	const services = createQuery(() => ({ ...servicesQuery(environmentId), enabled: allowed }));
	// `?service=redis` leads here for that one's lines; afterwards the page's own choice counts.
	let asked = page.url.searchParams.get('service');
	$effect(() => {
		const found = asked && services.data?.find((one) => one.service_name === asked);
		if (!services.data) return;
		asked = null;
		if (found) serviceId = found.service_id;
	});
	// A self-hosted server sends what the apps print to its bucket in chunks: a line shows a minute
	// or two later. While there is none, the page asks again by itself.
	const logs = createInfiniteQuery(() => ({
		...logsQuery(environmentId, { serviceId, stream, query, range }),
		enabled: allowed,
		placeholderData: keepPreviousData,
		refetchInterval: (q: { state: { data?: { pages: { data: unknown[] }[] } } }) =>
			!shell.cloud && q.state.data?.pages.every((page) => page.data.length === 0) ? 15_000 : false
	}));
	const found = $derived(logs.data?.pages.flatMap((page) => page.data) ?? []);

	// Live tail: lines as they are printed, newest on top like the search. The server filters by
	// service; output kind and text are filtered here, so changing them keeps what has arrived.
	const TAIL_LIMIT = 1000;
	let live = $state(false);
	let tailState = $state<TailState>('connecting');
	let tailError = $state<unknown>();
	let tailed = $state.raw<LogLine[]>([]);
	$effect(() => {
		if (!live || !allowed) return;
		const service = serviceId;
		tailed = [];
		tailError = undefined;
		return openTail(environmentId, service, {
			lines: (fresh) => (tailed = [...fresh.reverse(), ...tailed].slice(0, TAIL_LIMIT)),
			state: (state) => (tailState = state),
			refused(error) {
				tailError = error;
				live = false;
			}
		});
	});
	const needle = $derived(query.trim().toLowerCase());
	const lines = $derived(
		live
			? tailed.filter(
					(line) =>
						(!stream || line.stream === stream) &&
						(!needle || line.line.toLowerCase().includes(needle))
				)
			: found
	);
	const filtered = $derived(Boolean(serviceId || stream || query.trim()));

	const RANGE_LABEL: Record<LogRange, () => string> = {
		'15m': m.compute_logs_range_15m,
		'1h': m.compute_logs_range_1h,
		'6h': m.compute_logs_range_6h,
		'24h': m.compute_logs_range_24h,
		'7d': m.compute_logs_range_7d
	};
	const STREAMS: LogStream[] = ['stdout', 'stderr', 'system'];
	const serviceLabel = $derived(
		services.data?.find((s) => s.service_id === serviceId)?.service_name ??
			m.compute_logs_all_services()
	);
</script>

{#if !offered && !shell.cloud}
	<!-- A self-hosted server keeps logs in its bucket: without one they are off, not missing. -->
	<StorageOff what="logs" />
{:else if !offered}
	<EmptyState title={m.pillar_unavailable({ name: m.compute_tab_logs() })} />
{:else if !allowed}
	<EmptyState title={m.compute_logs_role()} />
{:else}
	<div class="fill [--log-edge:var(--edge)]">
		<div class="flex flex-wrap items-center gap-2 border-b px-(--edge) py-2">
			<Button
				variant={live ? 'secondary' : 'outline'}
				aria-pressed={live}
				onclick={() => (live = !live)}
			>
				<RadioIcon
					class={cn(live && tailState === 'live' && 'motion-safe:animate-pulse')}
					aria-hidden="true"
				/>
				{m.compute_logs_live()}
			</Button>
			{#if !live}
				<Select.Root
					type="single"
					value={range}
					onValueChange={(value) => (range = value as LogRange)}
				>
					<Select.Trigger class="w-auto" aria-label={m.compute_logs_range()}>
						{RANGE_LABEL[range]()}
					</Select.Trigger>
					<Select.Content>
						{#each LOG_RANGES as option (option)}
							<Select.Item value={option} label={RANGE_LABEL[option]()}>
								{RANGE_LABEL[option]()}
							</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			{/if}
			<Select.Root type="single" value={serviceId} onValueChange={(value) => (serviceId = value)}>
				<Select.Trigger class="w-auto" aria-label={m.compute_domain_service()}>
					<span class={serviceId ? 'font-mono text-[13px]' : ''}>{serviceLabel}</span>
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label={m.compute_logs_all_services()}>
						{m.compute_logs_all_services()}
					</Select.Item>
					{#each services.data ?? [] as option (option.service_id)}
						<Select.Item value={option.service_id} label={option.service_name}>
							<span class="font-mono text-[13px]">{option.service_name}</span>
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			<Select.Root
				type="single"
				value={stream}
				onValueChange={(value) => (stream = value as LogStream | '')}
			>
				<Select.Trigger class="w-auto" aria-label={m.compute_logs_all_streams()}>
					{stream ? STREAM[stream]() : m.compute_logs_all_streams()}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label={m.compute_logs_all_streams()}>
						{m.compute_logs_all_streams()}
					</Select.Item>
					{#each STREAMS as option (option)}
						<Select.Item value={option} label={STREAM[option]()}>{STREAM[option]()}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			<div class="relative min-w-40 flex-1 sm:max-w-64">
				<SearchIcon
					class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-gray-10"
					aria-hidden="true"
				/>
				<Input
					type="search"
					bind:value={term}
					aria-label={m.compute_logs_search()}
					placeholder={m.compute_logs_search()}
					maxlength={200}
					class="pl-8"
				/>
			</div>
			{#if !live}
				<Button
					variant="outline"
					size="icon"
					class="ml-auto"
					aria-label={m.compute_logs_refresh()}
					data-tooltip={m.compute_logs_refresh()}
					disabled={logs.isFetching}
					onclick={() => logs.refetch()}
				>
					<RotateCwIcon
						class={cn(logs.isFetching && 'motion-safe:animate-spin')}
						aria-hidden="true"
					/>
				</Button>
			{/if}
		</div>

		{#if tailError}
			<div class="border-b p-4"><QueryError error={tailError} /></div>
		{/if}

		{#if live}
			<p
				class="flex items-center gap-2 border-b px-(--edge) py-1.5 text-[13px] text-gray-11"
				role="status"
			>
				<span
					class={cn(
						'size-1.5 rounded-full',
						tailState === 'live' ? 'bg-success-solid' : 'bg-warning-solid'
					)}
					aria-hidden="true"
				></span>
				{tailState === 'live'
					? m.compute_logs_live_on()
					: tailState === 'connecting'
						? m.compute_logs_live_connecting()
						: m.compute_logs_live_reconnecting()}
				{#if tailed.length >= TAIL_LIMIT}
					<span>{m.compute_logs_live_capped({ count: formatNumber(TAIL_LIMIT) })}</span>
				{/if}
			</p>
			{#if lines.length === 0}
				<EmptyState
					title={tailed.length > 0
						? m.compute_logs_empty_filtered()
						: m.compute_logs_live_waiting()}
				/>
			{:else}
				<!-- Not a live region: a screen reader would read every request line as it arrives. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrolling region takes the keyboard) -->
				<div
					class="min-h-0 flex-1 overflow-y-auto py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					tabindex="0"
					role="log"
					aria-live="off"
					aria-label={m.compute_tab_logs()}
				>
					<LogLines {lines} showService={!serviceId} />
				</div>
			{/if}
		{:else if logs.isPending}
			<div class="grid gap-2.5 p-4" aria-busy="true">
				{#each [72, 55, 64, 40, 60, 48] as width (width)}
					<Skeleton class="h-3.5" style="width: {width}%" />
				{/each}
			</div>
		{:else if notOnServer(logs.error)}
			<EmptyState title={m.pillar_unavailable({ name: m.compute_tab_logs() })} />
		{:else if logs.isError}
			<div class="p-4"><QueryError error={logs.error} retry={() => logs.refetch()} /></div>
		{:else if lines.length === 0}
			<EmptyState
				title={filtered
					? m.compute_logs_empty_filtered()
					: shell.cloud
						? m.compute_logs_empty()
						: m.compute_logs_empty_soon()}
			/>
		{:else}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrolling region takes the keyboard) -->
			<div
				class={cn(
					'min-h-0 flex-1 overflow-y-auto py-2 transition-opacity outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
					logs.isPlaceholderData && 'opacity-60'
				)}
				tabindex="0"
				role="log"
				aria-label={m.compute_tab_logs()}
			>
				<LogLines {lines} showService={!serviceId} />
			</div>
			<div
				class="flex min-h-10 shrink-0 flex-wrap items-center gap-3 border-t py-1 pr-2 pl-(--edge) text-[13px] text-gray-11"
			>
				<span class="tabular-nums">
					{m.compute_logs_count({ count: formatNumber(lines.length) })}
				</span>
				{#if logs.hasNextPage}
					<Button
						variant="ghost"
						size="sm"
						class="ml-auto"
						disabled={logs.isFetchingNextPage}
						onclick={() => logs.fetchNextPage()}
					>
						{logs.isFetchingNextPage ? m.state_loading() : m.compute_logs_older()}
					</Button>
				{/if}
			</div>
		{/if}
	</div>
{/if}
