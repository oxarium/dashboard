<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import { POOLS, type JoinToken, type JoinTokenCreated, type Pool } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { onClientReset } from '#lib/features/auth/session.js';
	import {
		createJoinToken,
		joinTokensQuery,
		nodesQuery,
		refreshFleet,
		revokeJoinToken,
		workloadsQuery
	} from '#lib/features/fleet/api.js';
	import { actionFailed } from '#lib/features/fleet/feedback.js';
	import {
		DEFAULT_JOIN_EXPIRY,
		JOIN_EXPIRY,
		clock,
		defaultPool,
		findJoinedNode,
		knownIds,
		secondsLeft,
		type JoinExpiry
	} from '#lib/features/fleet/join.js';
	import { LIVE, live } from '#lib/features/fleet/live.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import LoaderIcon from '@lucide/svelte/icons/loader';
	import { createQuery } from '@tanstack/svelte-query';
	import { onDestroy, tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { toast } from 'svelte-sonner';

	const nodes = createQuery(() => nodesQuery({}));
	const workloads = createQuery(() => workloadsQuery());
	const tokens = createQuery(() => joinTokensQuery());

	// Preselect once the data that decides it is in; after that the choice is the person's.
	let pool = $state<Pool | null>(null);
	$effect(() => {
		if (pool !== null) return;
		const requested = page.url.searchParams.get('pool');
		if (requested || (nodes.data && workloads.data) || nodes.isError || workloads.isError)
			pool = defaultPool(requested, workloads.data, nodes.data?.length);
	});
	const chosenPool = $derived(pool ?? 'compute');
	let expiry = $state<JoinExpiry>(DEFAULT_JOIN_EXPIRY);
	const EXPIRY_LABEL: Record<JoinExpiry, () => string> = {
		15: m.join_expiry_15m,
		60: m.join_expiry_1h,
		1440: m.join_expiry_24h
	};
	const expiryLabel = (minutes: JoinExpiry) => EXPIRY_LABEL[minutes]();

	/** The command is shown once and dropped from memory when leaving the page. */
	let created = $state<JoinTokenCreated | null>(null);
	let known: ReadonlySet<string> = knownIds([]);
	let formEl = $state<HTMLFormElement | null>(null);
	let commandBox = $state<HTMLDivElement | null>(null);
	const form = new FormController(() => formEl);

	function reset() {
		created = null;
		known = knownIds([]);
	}
	onDestroy(reset);
	onDestroy(onClientReset(reset));

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		await form.run(async () => {
			// Remember who is already here, so the new server is recognised when it shows up.
			const before = await queryClient.fetchQuery(nodesQuery({})).catch(() => nodes.data ?? []);
			known = knownIds(before);
			created = await createJoinToken(chosenPool, expiry);
			void queryClient.invalidateQueries({ queryKey: keys.joinTokens });
			await tick();
			// The card's title says what to do with the command: focus lands there.
			const heading = commandBox?.querySelector('h2');
			heading?.setAttribute('tabindex', '-1');
			heading?.focus();
		});
	}

	// Countdown, one tick per second while a command is on screen.
	let nowMs = $state(Date.now());
	$effect(() => {
		if (!created) return;
		nowMs = Date.now();
		const id = setInterval(() => (nowMs = Date.now()), 1000);
		return () => clearInterval(id);
	});
	const left = $derived(created ? secondsLeft(created.expires_at, nowMs) : 0);
	const expired = $derived(created !== null && left === 0);
	// Keep looking for a minute after expiry: a join started just in time may still land.
	const waiting = $derived(
		created !== null && new Date(created.expires_at).getTime() + 60_000 > nowMs
	);

	const joining = createQuery(() => ({
		...nodesQuery({}),
		...live(LIVE.joining),
		enabled: waiting
	}));
	$effect(() => {
		if (!created) return;
		const joined = findJoinedNode(joining.data, known, created);
		if (!joined) return;
		const target = to.node(joined.id);
		toast.success(m.join_joined({ hostname: joined.hostname }));
		reset();
		void refreshFleet();
		void goto(target);
	});

	const revoking = new SvelteSet<string>();
	async function revoke(token: JoinToken) {
		revoking.add(token.id);
		try {
			await revokeJoinToken(token.id);
			queryClient.setQueryData<JoinToken[]>(keys.joinTokens, (list) =>
				list?.filter((t) => t.id !== token.id)
			);
			if (created?.id === token.id) reset();
			toast.success(m.join_revoked());
		} catch (error) {
			actionFailed(error);
		} finally {
			revoking.delete(token.id);
		}
	}
</script>

<PageHeader title={m.servers_add()} />

<div class="grid max-w-3xl gap-6">
	{#if created}
		<div bind:this={commandBox} class="grid">
			<Card title={m.join_run_title({ pool: created.pool })} flush>
				<div class="grid gap-3 p-5">
					<div class="relative rounded-lg border bg-gray-2">
						<pre
							class="overflow-x-auto px-3 py-2.5 pr-24 font-mono text-[12.5px] leading-relaxed break-all whitespace-pre-wrap"><code
								>{created.command}</code
							></pre>
						<div class="absolute top-1.5 right-1.5">
							<CopyButton value={created.command} />
						</div>
					</div>
					<p class="text-sm text-warning-text">{m.join_shown_once()}</p>
				</div>
				<div
					class="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-5 py-2 text-sm"
				>
					{#if expired}
						<p role="status" class="text-danger-text">{m.join_expired()}</p>
					{:else}
						<p role="status" class="flex items-center gap-2">
							<LoaderIcon
								class="size-4 animate-spin text-gray-11 motion-reduce:animate-none"
								aria-hidden="true"
							/>
							{m.join_waiting()}
						</p>
						<p class="text-gray-11">
							{m.join_expires_in()}
							<time class="font-medium text-foreground tabular-nums" datetime={created.expires_at}>
								{clock(left)}
							</time>
						</p>
					{/if}
					<Button variant="outline" size="sm" class="ml-auto" onclick={reset}>
						{m.join_create_another()}
					</Button>
				</div>
			</Card>
		</div>
	{:else}
		<Card title={m.join_new_card()}>
			<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-4">
				<FormError message={form.error} calm={form.calm} />
				<div class="grid gap-4 sm:grid-cols-2">
					<div class="grid gap-1.5">
						<span id="join-pool-label" class="text-sm font-medium">{m.field_pool()}</span>
						<Select.Root
							type="single"
							value={chosenPool}
							onValueChange={(value) => (pool = value as Pool)}
						>
							<Select.Trigger class="w-full" aria-labelledby="join-pool-label">
								<span class="font-mono text-[13px]">{chosenPool}</span>
							</Select.Trigger>
							<Select.Content>
								{#each POOLS as option (option)}
									<Select.Item value={option} label={option}>
										<span class="font-mono text-[13px]">{option}</span>
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
					<div class="grid gap-1.5">
						<span id="join-expiry-label" class="text-sm font-medium">{m.join_expires()}</span>
						<Select.Root
							type="single"
							value={String(expiry)}
							onValueChange={(value) => (expiry = Number(value) as JoinExpiry)}
						>
							<Select.Trigger class="w-full" aria-labelledby="join-expiry-label">
								{expiryLabel(expiry)}
							</Select.Trigger>
							<Select.Content>
								{#each JOIN_EXPIRY as option (option)}
									<Select.Item value={String(option)} label={expiryLabel(option)}>
										{expiryLabel(option)}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</div>
				<div>
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_working() : m.join_create()}
					</Button>
				</div>
			</form>
		</Card>
	{/if}

	{#if (tokens.data ?? []).length > 0}
		<Card title={m.join_unused()} count={formatNumber(tokens.data?.length ?? 0)} flush>
			<Table.Root class={IN_CARD}>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.field_pool()}</Table.Head>
						<Table.Head class="hidden sm:table-cell">{m.field_created_by()}</Table.Head>
						<Table.Head class="text-right">{m.field_expires()}</Table.Head>
						<Table.Head class="w-24"><span class="sr-only">{m.field_actions()}</span></Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each tokens.data ?? [] as token (token.id)}
						<Table.Row>
							<Table.Cell class="font-mono text-[13px]">{token.pool}</Table.Cell>
							<Table.Cell class="hidden sm:table-cell">
								<ActorLabel actor={token.created_by} />
							</Table.Cell>
							<Table.Cell class="text-right text-gray-11">
								<RelativeTime iso={token.expires_at} />
							</Table.Cell>
							<Table.Cell class="text-right">
								<Button
									variant="ghost"
									size="sm"
									class="text-danger-text"
									disabled={revoking.has(token.id)}
									onclick={() => revoke(token)}
								>
									{m.action_revoke()}
									<span class="sr-only">{token.pool}</span>
								</Button>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</Card>
	{/if}
</div>
