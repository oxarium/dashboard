<script lang="ts">
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import NavIcon from './NavIcon.svelte';

	/** Two-step verification is required (WS-04): a short notice while browsing. */
</script>

<p
	role="status"
	class="mx-3 mb-2 flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-warning-line bg-warning-subtle px-3.5 py-2 text-sm text-warning-text shadow-xs"
>
	<NavIcon name="shield-exclamation-point" class="size-4 shrink-0" />
	<span>{m.mfa_required_notice()}</span>
	<a
		href={withQuery(to.security(), { next: page.url.pathname + page.url.search })}
		class="font-medium underline underline-offset-2 hover:no-underline"
	>
		{m.mfa_required_action()}
	</a>
</p>
