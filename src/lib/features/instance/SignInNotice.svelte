<script lang="ts">
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import type { SignInUnavailableReason } from '#lib/features/enduser/api.js';
	import { sinceTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { SIGN_IN_COMMAND, type InstanceSignIn } from './sign-in';

	/**
	 * Whose end users cannot sign in now, since when and why, and what to do about it on the
	 * server: five by name, those it has been so for the longest first. Nothing while all of them
	 * can.
	 */
	let { signIn }: { signIn: InstanceSignIn } = $props();

	const NAMED = 5;
	const LINE: Record<
		SignInUnavailableReason,
		(words: { workspace: string; since: string }) => string
	> = {
		router: m.signin_away_line_router,
		refused: m.signin_away_line_refused,
		database: m.signin_away_line_database
	};
	const named = $derived(signIn.unavailable.slice(0, NAMED));
	const others = $derived(signIn.unavailable.length - named.length);
	const reasons = $derived(
		(['router', 'refused', 'database'] as const).filter((reason) =>
			named.some((workspace) => workspace.reason === reason)
		)
	);
</script>

{#if named.length > 0}
	<section
		role="status"
		class="notice notice-danger mb-6 flex flex-wrap items-center gap-x-8 gap-y-3 pl-5 before:hidden"
		data-testid="sign-in-unavailable"
	>
		<ul class="grid min-w-0 flex-1 basis-80 gap-1 [overflow-wrap:anywhere]">
			{#each named as { workspace_id, workspace_name, reason, since } (workspace_id)}
				<li class="flex gap-3">
					<span class="mt-1.5 dot text-red" aria-hidden="true"></span>
					<span class="min-w-0">
						{LINE[reason]({ workspace: workspace_name, since: sinceTime(since) })}
					</span>
				</li>
			{/each}
			{#if others > 0}
				<li class="pl-5 text-gray-11">{m.signin_away_others({ count: others })}</li>
			{/if}
		</ul>
		<dl class="grid min-w-0 gap-2 text-[13px] max-sm:w-full">
			{#each reasons as reason (reason)}
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
					<dt class="text-gray-11">
						{reason === 'router' ? m.signin_away_start() : m.signin_away_more()}
					</dt>
					<dd
						class="ml-auto flex min-w-0 items-center gap-2 rounded-md border border-line bg-sheet py-1 pr-1 pl-3 max-sm:w-full"
					>
						<code class="min-w-0 flex-1 font-mono [overflow-wrap:anywhere]">
							{SIGN_IN_COMMAND[reason]}
						</code>
						<CopyButton value={SIGN_IN_COMMAND[reason]} variant="ghost" size="icon-sm" />
					</dd>
				</div>
			{/each}
		</dl>
	</section>
{/if}
