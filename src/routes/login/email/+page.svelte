<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import AuthFrame from '#lib/components/common/AuthFrame.svelte';
	import { verifyEmailLink } from '#lib/features/auth/api.js';
	import { safeNext } from '#lib/features/auth/redirect.js';
	import { m } from '#lib/paraglide/messages.js';
	import { resolvePath, to, withQuery } from '#lib/routes.js';

	/**
	 * Where a mailed sign-in link lands (`/login/email#token=`). The page posts the token: opening
	 * the link alone never signs in, because mail scanners open links too. A link that ran out or
	 * was used sends the person back to ask for another.
	 */
	const token = new URLSearchParams(page.url.hash.slice(1)).get('token');

	$effect(() => {
		void (async () => {
			if (!token) return goto(to.login(), { replace: true });
			history.replaceState(history.state, '', page.url.pathname);
			try {
				const answer = await verifyEmailLink(token);
				if (answer.status === 'mfa_required' && answer.mfa_ticket) {
					const step = withQuery(to.loginMfa(), { next: safeNext(answer.return_to) });
					return await goto(`${step}#mfa_ticket=${answer.mfa_ticket}`, { replace: true });
				}
				await queryClient.resetQueries({ queryKey: keys.me });
				await goto(resolvePath(safeNext(answer.return_to)), { replace: true });
			} catch {
				await goto(`${to.login()}#error=link_expired`, { replace: true });
			}
		})();
	});
</script>

<AuthFrame title={m.login_link_opening()}>
	<p role="status" class="text-gray-11">{m.state_signing_in()}</p>
</AuthFrame>
