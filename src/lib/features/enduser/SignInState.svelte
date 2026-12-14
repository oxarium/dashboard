<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Inspector from '#lib/components/common/Inspector.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import type { StatusView } from '#lib/features/fleet/status.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
	import { createQuery } from '@tanstack/svelte-query';
	import { workspaceAuthQuery, type SignInState, type SignInStateReason } from './api';

	/**
	 * Whether the workspace's sign-in pages serve: a dot and one word. Selecting it shows why
	 * beside the page (`?open=sign-in-state`). Nothing while sign-in is off or the server does not say.
	 */
	let { workspaceId }: { workspaceId: string } = $props();

	const shell = useShell();
	const auth = createQuery(() => workspaceAuthQuery(workspaceId));
	const state = $derived(auth.data?.enabled ? (auth.data.state ?? null) : null);
	const reason = $derived(auth.data?.state_reason ?? null);

	const VIEW: Record<SignInState, () => StatusView> = {
		preparing: () => ({ label: m.signin_state_preparing(), tone: 'progress' }),
		ready: () => ({ label: m.signin_state_ready(), tone: 'success' }),
		failed: () => ({ label: m.signin_state_failed(), tone: 'danger' })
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
	{@const view = VIEW[state]()}
	<a
		href={withQuery(here, { open: OPEN })}
		data-sveltekit-noscroll
		data-sveltekit-keepfocus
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
			footer={state !== 'ready' && shell.has('databases') ? actions : undefined}
		>
			<dl class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5 text-sm">
				<dt class={TERM}>{m.field_status()}</dt>
				<dd><StatusBadge {view} class="text-sm" /></dd>
				<dt class={TERM}>{m.signin_state_why()}</dt>
				<dd class="grid gap-2">
					{#if state === 'ready'}
						<p>{m.signin_state_ready_body()}</p>
					{:else}
						{#if reason && REASON[reason]}<p>{REASON[reason]()}</p>{/if}
						<p class="text-gray-11">{m.signin_state_wait()}</p>
					{/if}
				</dd>
			</dl>
		</Inspector>
	{/if}
{/if}
