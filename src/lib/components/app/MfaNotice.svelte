<script lang="ts">
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';

	/** Two-step verification is required (WS-04): a short notice while browsing. */
</script>

<p
	role="status"
	class="notice mx-(--edge) my-2 flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1"
>
	<span>{m.mfa_required_notice()}</span>
	<a
		href={withQuery(to.security(), { next: page.url.pathname + page.url.search })}
		class="font-medium underline underline-offset-2 hover:no-underline"
	>
		{m.mfa_required_action()}
	</a>
</p>
