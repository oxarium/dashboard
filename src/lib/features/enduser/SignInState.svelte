<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Inspector from '#lib/components/common/Inspector.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import type { StatusView } from '#lib/features/fleet/status.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
	import { createQuery } from '@tanstack/svelte-query';
	import {
		workspaceAuthQuery,
		type SignInState,
		type SignInStateReason,
		type SignInUnavailableReason
	} from './api';

	/**
	 * Whether the workspace's sign-in pages serve: a dot and one word. While they do not, or nobody
	 * can sign in because the workspace's database does not answer, selecting it shows the reason
	 * beside the page (`?open=sign-in-state`). Nothing while sign-in is off or the server does not
	 * say.
	 */
	let { workspaceId }: { workspaceId: string } = $props();

	const shell = useShell();
	const auth = createQuery(() => workspaceAuthQuery(workspaceId));
	const state = $derived(auth.data?.enabled ? (auth.data.state ?? null) : null);
	const reason = $derived(auth.data?.state_reason ?? null);
	const away = $derived(state === 'ready' ? (auth.data?.unavailable ?? null) : null);

	const VIEW: Record<SignInState, () => StatusView> = {
		preparing: () => ({ label: m.signin_state_preparing(), tone: 'progress' }),
		ready: () => ({ label: m.signin_state_ready(), tone: 'success' }),
		failed: () => ({ label: m.signin_state_failed(), tone: 'danger' })
	};
	const viewOf = (state: SignInState): StatusView =>
		away ? { label: m.signin_state_away(), tone: 'danger' } : VIEW[state]();
	const AWAY: Record<SignInUnavailableReason, () => string> = {
		database: m.signin_away_database,
		router: m.signin_away_router,
		refused: m.signin_away_refused
	};
	const REASON: Record<SignInStateReason, () => string> = {
		creating_database: m.signin_reason_creating_database,
		unschedulable: m.signin_reason_unschedulable,
		database_busy: m.signin_reason_database_busy,
		applying_schema: m.signin_reason_applying_schema,
		database_failed: m.signin_reason_database_failed,
		schema_failed: m.signin_reason_schema_failed
	};

	const OPEN = 'sign-in-state';
	const here = $derived(page.url.pathname as ResolvedPathname);
	const open = $derived(page.url.searchParams.get('open') === OPEN);
	const close = () => goto(here, { reset: false });
	const TERM = 'text-[13px] text-gray-11';
</script>

{#snippet actions()}
	{#if shell.workspace}
		<Button variant="outline" href={to.workspaceDatabase(shell.workspace.slug)}>
			{m.signin_state_open_database()}
		</Button>
	{/if}
{/snippet}

{#if state}
	{@const view = viewOf(state)}
	{#if state === 'ready' && !away}
		<!-- Serving needs no explaining: the word is not a way in to anything. -->
		<span data-testid="sign-in-state"><StatusBadge {view} /></span>
	{:else}
		<a
			href={withQuery(here, { open: OPEN })}
			data-sveltekit-reset="false"
			aria-current={open ? 'true' : undefined}
			aria-label={m.signin_state_label({ state: view.label })}
			data-testid="sign-in-state"
			class="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
		>
			<StatusBadge {view} />
		</a>
		{#if open}
			<Inspector
				title={m.enduser_signin_page()}
				onclose={close}
				footer={shell.has('databases') ? actions : undefined}
			>
				<dl class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5 text-sm">
					<dt class={TERM}>{m.field_status()}</dt>
					<dd><StatusBadge {view} class="text-sm" /></dd>
					{#if away}
						{#if AWAY[away.reason]}
							<dt class={TERM}>{m.field_reason()}</dt>
							<dd>
								{away.reason === 'router' && shell.cloud
									? m.signin_away_router_hosted()
									: AWAY[away.reason]()}
							</dd>
						{/if}
						<dt class={TERM}>{m.field_since()}</dt>
						<dd class="tabular-nums">{dateTime(away.since)}</dd>
					{:else if reason && REASON[reason]}
						<dt class={TERM}>{m.field_reason()}</dt>
						<dd>
							{reason === 'unschedulable' && shell.cloud
								? m.signin_reason_unschedulable_hosted()
								: REASON[reason]()}
						</dd>
					{/if}
				</dl>
			</Inspector>
		{/if}
	{/if}
{/if}
