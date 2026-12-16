<script lang="ts">
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';

	/** Two-step verification is required (WS-04): a short notice while browsing. */
</script>

<p role="status" class="strip strip-warning">
	<span class="dot text-amber" aria-hidden="true"></span>
	<span>{m.mfa_required_notice()}</span>
	<a
		href={withQuery(to.security(), { next: page.url.pathname + page.url.search })}
		class="font-medium underline underline-offset-2 hover:no-underline"
	>
		{m.mfa_required_action()}
	</a>
</p>
