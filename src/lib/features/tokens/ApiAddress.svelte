<script lang="ts">
	import { scrollFocus } from '#lib/components/common/scroll-focus.js';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { apiOrigin, loginLine } from '#lib/features/compute/first-deploy.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Where a token is used: the line that signs `oxa` in with it, and the API's address for
	 * programs (with its `/v1`). The project page's first deploy sends people here for a token.
	 */
	const login = $derived(loginLine());
	const address = $derived(`${apiOrigin()}/v1`);
	const rows = $derived([
		{ id: 'login', label: m.tokens_login(), value: login, copy: m.first_deploy_login_copy() },
		{
			id: 'address',
			label: m.tokens_api_address(),
			value: address,
			copy: m.tokens_api_address_copy()
		}
	]);
</script>

<section class="card" aria-label={m.tokens_api_address()} data-testid="api-address">
	{#each rows as row, i (row.id)}
		<div
			class={[
				'flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-2.5 sm:px-6',
				i > 0 && 'border-t border-line'
			]}
			data-testid="api-{row.id}"
		>
			<span class="w-44 shrink-0 text-sm font-semibold">{row.label}</span>
			<span
				class="flex h-9 min-w-0 flex-1 basis-64 items-center gap-2 rounded-md border border-line bg-paper/60 pr-1 pl-3"
			>
				<code
					class="min-w-0 flex-1 [scrollbar-width:thin] overflow-x-auto font-mono text-[13px] whitespace-nowrap"
					use:scrollFocus={m.code_scroll_region()}
				>
					{row.value}
				</code>
				<CopyButton value={row.value} variant="ghost" size="icon-sm" label={row.copy} />
			</span>
		</div>
	{/each}
</section>
