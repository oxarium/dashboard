<script lang="ts">
	import { goto } from '$app/navigation';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import ItemHeader from '#lib/components/common/ItemHeader.svelte';
	import { now } from '#lib/components/common/now.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { idleDuration, terminalEnd } from '#lib/features/compute/status.js';
	import type { TerminalEnd } from '#lib/features/compute/terminal.js';
	import TerminalScreen from '#lib/features/compute/TerminalScreen.svelte';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime, relativeTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { endSandbox, extendSandbox, sandboxKeys, sandboxQuery } from './api';
	import MadeBy from './MadeBy.svelte';
	import OpenPort from './OpenPort.svelte';
	import { imageName, mayEnter, MIB, moreTimes, sandboxView } from './words';

	/** One sandbox: a shell in it, and what else can be done with it while it lives. */
	let {
		sandboxId,
		environmentId,
		environmentName,
		production
	}: {
		sandboxId: string;
		environmentId: string;
		environmentName: string;
		production: boolean;
	} = $props();

	const shell = useShell();
	const list = $derived(
		to.compute(shell.workspace!.slug, shell.project!.id, environmentName, 'sandboxes')
	);
	const one = createQuery(() => sandboxQuery(sandboxId));
	const sandbox = $derived(one.data);
	const may = $derived(
		sandbox !== undefined &&
			mayEnter(sandbox, { accountId: shell.account.id, role: shell.role, production })
	);
	const later = $derived(sandbox ? moreTimes(sandbox, now.current) : []);

	let phase = $state<'connecting' | 'live' | 'over'>('connecting');
	let end = $state<TerminalEnd>();
	let refusal = $state<unknown>();
	/** Each opening is a new terminal. */
	let opening = $state(0);
	function connect() {
		phase = 'connecting';
		[end, refusal] = [undefined, undefined];
		opening += 1;
	}
	function ended(how: TerminalEnd) {
		end = how;
		phase = 'over';
		// It may have ended with the whole sandbox.
		if (how.problem) void one.refetch();
	}

	let porting = $state(false);
	let ending = $state(false);
	let busy = $state(false);
	async function more(seconds: number) {
		busy = true;
		try {
			queryClient.setQueryData(sandboxKeys.one(sandboxId), await extendSandbox(sandboxId, seconds));
		} catch (error) {
			toastFailure(error);
			void one.refetch();
		} finally {
			busy = false;
		}
	}
	async function stop() {
		await endSandbox(sandboxId);
		void queryClient.invalidateQueries({ queryKey: sandboxKeys.living(environmentId) });
		void queryClient.invalidateQueries({ queryKey: sandboxKeys.ended(environmentId) });
		await goto(list);
		queryClient.removeQueries({ queryKey: sandboxKeys.one(sandboxId) });
	}
</script>

{#if one.isPending}
	<div class="grid gap-4" aria-busy="true">
		<Skeleton class="h-6 w-28" /><Skeleton class="h-8 w-72" /><Skeleton class="h-80" />
	</div>
{:else if one.isError}
	<QueryError error={one.error} retry={() => one.refetch()} />
{:else if sandbox}
	<ItemHeader title={imageName(sandbox.image)} back={{ href: list, label: m.sandboxes_title() }}>
		{#snippet meta()}
			<StatusBadge view={sandboxView(sandbox)} />
			{#if sandbox.ended_at}
				<RelativeTime iso={sandbox.ended_at} />
			{:else if sandbox.ends_at}
				<time
					datetime={sandbox.ends_at}
					data-tooltip={dateTime(sandbox.ends_at)}
					class="tabular-nums"
				>
					{m.sandbox_ends({
						when: relativeTime(sandbox.ends_at, now.current, undefined, 'narrow')
					})}
				</time>
			{/if}
			<span class="tabular-nums">{m.size_ram({ size: bytes(sandbox.memory_mb * MIB) })}</span>
			{#if !sandbox.internet}<span>{m.sandbox_offline()}</span>{/if}
			<MadeBy {sandbox} />
		{/snippet}
		{#snippet actions()}
			{#if may && sandbox.state !== 'ended'}
				<Button variant="outline" onclick={() => (porting = true)}>{m.sandbox_port_open()}</Button>
				{#if later.length > 0}
					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Button {...props} variant="outline" disabled={busy}>{m.sandbox_more()}</Button>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end">
							{#each later as { seconds, longest } (seconds)}
								<DropdownMenu.Item onSelect={() => more(seconds)}>
									{longest
										? m.sandbox_more_longest()
										: m.sandbox_more_from_now({ time: idleDuration(seconds) })}
								</DropdownMenu.Item>
							{/each}
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				{/if}
				<Button variant="destructive" onclick={() => (ending = true)}>{m.sandbox_stop()}</Button>
			{/if}
		{/snippet}
	</ItemHeader>

	{#if sandbox.state === 'ended'}
		<EmptyState icon="container" title={sandbox.detail ?? m.sandbox_gone()} />
	{:else if !may}
		<EmptyState
			icon="container"
			title={production ? m.sandbox_role_production() : m.sandbox_role()}
		/>
	{:else if refusal}
		<QueryError error={refusal} retry={connect} />
	{:else}
		<!-- As high as the window leaves room for, and never so low that a program has no lines. -->
		<div
			class="flex h-[max(20rem,calc(100dvh-20rem))] flex-col overflow-hidden rounded-lg border border-line bg-sheet shadow-(--elev-sm) [--edge:1.25rem]"
		>
			{#if sandbox.state === 'running'}
				{#key opening}
					<TerminalScreen
						name={imageName(sandbox.image)}
						place={{ sandboxId }}
						onstarted={() => (phase = 'live')}
						onended={ended}
						onrefused={(error) => {
							refusal = error;
							void one.refetch();
						}}
					/>
				{/key}
			{:else}
				<div class="flex-1" aria-busy="true"></div>
			{/if}
			<div
				class="flex min-h-10 shrink-0 flex-wrap items-center gap-3 border-t border-line px-(--edge) py-2 text-[13px] text-gray-11"
			>
				<p class="flex items-center gap-2" role="status">
					{#if end}
						{terminalEnd(end)}
					{:else}
						<span
							class={cn(
								'size-1.5 rounded-full',
								phase === 'live' ? 'bg-success-solid' : 'bg-warning-solid'
							)}
							aria-hidden="true"
						></span>
						{sandbox.state === 'starting'
							? m.compute_status_starting()
							: phase === 'live'
								? m.compute_terminal_on()
								: m.compute_logs_live_connecting()}
					{/if}
				</p>
				{#if end}
					<Button class="ml-auto" size="sm" onclick={connect}>{m.compute_terminal_again()}</Button>
				{/if}
			</div>
		</div>
	{/if}
	{#if may && sandbox.state !== 'ended'}
		<OpenPort bind:open={porting} {sandboxId} />
		<ConfirmDialog
			bind:open={ending}
			title={m.sandbox_stop_title()}
			description={m.sandbox_stop_text()}
			confirmLabel={m.sandbox_stop()}
			onConfirm={stop}
		/>
	{/if}
{/if}
