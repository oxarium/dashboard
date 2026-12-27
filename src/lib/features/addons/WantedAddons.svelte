<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';

	/**
	 * What the project's code works with and does not have yet, as rows of the list where it would
	 * stand. One click opens the dialog on it: here, or on the page where `href` leads.
	 */
	let {
		wanted,
		onadd,
		href
	}: {
		wanted: readonly { slug: string; name: string }[];
		onadd?: (slug: string) => unknown;
		href?: (slug: string) => ResolvedPathname;
	} = $props();
</script>

{#each wanted as { slug, name } (slug)}
	<li class="row min-h-11 gap-3 text-[13px]" data-testid="addon-wanted">
		<span class="flex min-w-0 flex-1 items-baseline gap-2 py-2.5">
			<span class="truncate text-sm font-medium">{name}</span>
			<span class="truncate text-gray-11">{m.addon_wanted()}</span>
		</span>
		<Button
			size="sm"
			variant="outline"
			aria-label={m.addon_add_title({ name })}
			{...href ? { href: href(slug) } : { onclick: () => onadd?.(slug) }}
		>
			{m.action_add()}
		</Button>
	</li>
{/each}
