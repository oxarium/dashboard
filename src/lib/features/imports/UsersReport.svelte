<script lang="ts">
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ImportReport } from './api';
	import { countEntries, skipReason, total, withoutPassword } from './status';

	/** The Supabase users: who comes along, who does not and why, and how each will sign in. */
	let { auth, completed }: { auth: NonNullable<ImportReport['auth']>; completed: boolean } =
		$props();

	const skipped = $derived(countEntries(auth.skipped));
	const providers = $derived(countEntries(auth.unsupported_providers));
	const noPassword = $derived(withoutPassword(auth));
	const providerName = (id: string) =>
		({
			github: 'GitHub',
			gitlab: 'GitLab',
			apple: 'Apple',
			azure: 'Microsoft',
			facebook: 'Facebook',
			twitter: 'X (Twitter)',
			discord: 'Discord',
			bitbucket: 'Bitbucket',
			slack: 'Slack',
			linkedin_oidc: 'LinkedIn',
			phone: m.import_provider_phone()
		})[id] ?? id;
</script>

<section aria-labelledby="import-users" class="grid gap-3">
	<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
		<h2 id="import-users" class="text-base font-semibold">{m.import_users()}</h2>
		<span class="text-sm text-gray-11 tabular-nums">
			{m.import_users_summary({
				importable: formatNumber(auth.importable ?? 0),
				users: formatNumber(auth.users ?? 0),
				with_password: formatNumber(auth.with_password ?? 0)
			})}
		</span>
	</div>
	<p class="max-w-prose text-sm text-gray-11">
		{completed ? m.import_users_written() : m.import_users_when()}
	</p>
	{#if skipped.length > 0}
		<div class="grid gap-2 card p-4 text-sm">
			<h3 class="font-medium">
				{m.import_users_skipped({ count: formatNumber(total(auth.skipped)) })}
			</h3>
			<ul class="grid gap-1" aria-label={m.import_users_skipped_list()}>
				{#each skipped as [reason, count] (reason)}
					<li class="flex items-baseline gap-2">
						<span class="w-10 shrink-0 text-right tabular-nums">{formatNumber(count)}</span>
						<span class="text-gray-11">{skipReason(reason)}</span>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
	{#if providers.length > 0}
		<div
			class="grid gap-2 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm"
		>
			<h3 class="font-medium text-warning-text">{m.import_users_providers_title()}</h3>
			<ul class="grid gap-1" aria-label={m.import_users_providers_title()}>
				{#each providers as [provider, count] (provider)}
					<li class="flex items-baseline gap-2">
						<span class="w-10 shrink-0 text-right tabular-nums">{formatNumber(count)}</span>
						<span>{m.import_users_provider_line({ provider: providerName(provider) })}</span>
					</li>
				{/each}
			</ul>
			<p>{m.import_users_providers_note()}</p>
		</div>
	{/if}
	{#if noPassword > 0}
		<p class="max-w-prose text-sm text-gray-11">
			{m.import_users_no_password({ count: formatNumber(noPassword) })}
		</p>
	{/if}
</section>
