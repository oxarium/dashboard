<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ImportReport } from './api';
	import {
		comesAlong,
		comesWithLess,
		providerName,
		sessionsBehind,
		staysBehind,
		storageKey,
		type Counted
	} from './status';

	/** The Supabase users: who comes and with what, who does not, and what has to be ready for them. */
	let { auth, signIn }: { auth: NonNullable<ImportReport['auth']>; signIn: string } = $props();

	const groups = $derived(
		[
			{ title: m.import_users_come(), rows: comesAlong(auth) },
			{ title: m.import_users_less(), rows: comesWithLess(auth) },
			{ title: m.import_users_behind(), rows: staysBehind(auth) },
			{ title: m.import_sessions_behind(), rows: sessionsBehind(auth) }
		].filter((group) => group.rows.length > 0)
	);
	const taken = $derived(auth.taken_addresses ?? []);
	const providers = $derived(auth.providers_to_set_up ?? []);

	const REFRESH =
		'const { error } = await supabase.auth.getUser()\n' +
		'if (error?.status === 403) await supabase.auth.refreshSession()';
	const key = $derived(storageKey(auth));
	const code = $derived(
		(auth.sessions?.importable ?? 0) > 0
			? [
					...(key ? [{ what: m.import_app_key(), lines: key }] : []),
					{ what: m.import_app_refresh(), lines: REFRESH }
				]
			: []
	);
</script>

{#snippet counted(title: string, rows: Counted[])}
	<div class="grid content-start gap-2 text-sm">
		<h3 class="font-medium">{title}</h3>
		<ul class="grid gap-1" aria-label={title}>
			{#each rows as row (row.text)}
				<li class="flex items-baseline gap-2">
					<span class="w-12 shrink-0 text-right tabular-nums">{formatNumber(row.count)}</span>
					<span class="text-gray-11">{row.text}</span>
				</li>
			{/each}
		</ul>
	</div>
{/snippet}

{#if providers.length > 0}
	<Card title={m.import_providers_on()} flush>
		{#snippet actions()}
			<Button href={signIn} size="sm" variant="outline">{m.import_open_signin_settings()}</Button>
		{/snippet}
		<ul class="rows" aria-label={m.import_providers_on()}>
			{#each providers as { provider, callback } (provider)}
				<li class="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3 text-sm">
					<span class="w-28 shrink-0 font-medium">{providerName(provider)}</span>
					{#if callback}
						<code class="min-w-0 flex-1 font-mono text-[13px] break-all">{callback}</code>
						<CopyButton
							value={callback}
							label={m.import_copy_callback()}
							name={m.import_copy_callback_named({ provider: providerName(provider) })}
						/>
					{/if}
				</li>
			{/each}
		</ul>
	</Card>
{/if}

<Card title={m.import_users()} count={formatNumber(auth.users ?? 0)}>
	<div class="grid gap-x-8 gap-y-5 md:grid-cols-2">
		{#each groups as group (group.title)}
			{@render counted(group.title, group.rows)}
		{/each}
	</div>
	{#if taken.length > 0}
		<p class="mt-5 text-sm break-words">
			{m.import_users_taken()}
			<span class="font-mono text-[13px]">{taken.join(', ')}</span>
		</p>
	{/if}
	{#if auth.sessions?.unread}
		<p class="notice mt-5 text-sm">{m.import_sessions_unread()}</p>
	{/if}
</Card>

{#if code.length > 0}
	<Card title={m.import_app()} flush>
		<ul class="rows" aria-label={m.import_app()}>
			{#each code as { what, lines } (what)}
				<li class="grid gap-2 px-5 py-3 text-sm">
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
						<span>{what}</span>
						<CopyButton
							value={lines}
							label={m.import_copy_code()}
							name={m.import_copy_code_named({ what })}
						/>
					</div>
					<pre
						class="overflow-x-auto rounded-md bg-gray-2 px-3 py-2 font-mono text-[12.5px]">{lines}</pre>
				</li>
			{/each}
		</ul>
	</Card>
{/if}
