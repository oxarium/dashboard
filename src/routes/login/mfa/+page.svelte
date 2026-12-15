<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import AuthFrame from '#lib/components/common/AuthFrame.svelte';
	import SignInForm from '#lib/features/auth/SignInForm.svelte';
	import { safeNext } from '#lib/features/auth/redirect.js';
	import { m } from '#lib/paraglide/messages.js';
	import { resolvePath, to } from '#lib/routes.js';

	/**
	 * The second step of a sign-in whose first step happened elsewhere: GitHub, Google or an
	 * emailed link hand over a ticket (`#mfa_ticket=`), and the code finishes it. The ticket
	 * leaves the address bar at once.
	 */
	const hash = new URLSearchParams(page.url.hash.slice(1));
	const ticket = hash.get('mfa_ticket');
	const next = safeNext(page.url.searchParams.get('next'));
	let mfa = $state(true);

	$effect(() => {
		if (!ticket) void goto(to.login(), { replace: true });
		else history.replaceState(history.state, '', page.url.pathname + page.url.search);
	});
	// The ticket ran out: the form went back to its first step, which belongs to the sign-in page.
	$effect(() => {
		if (!mfa) void goto(to.login(), { replace: true });
	});

	async function finish() {
		await queryClient.resetQueries({ queryKey: keys.me });
		await goto(resolvePath(next), { replace: true });
	}
</script>

<AuthFrame title={m.login_mfa_title()}>
	{#if ticket}
		<SignInForm bind:mfa start={ticket} ondone={finish} />
	{/if}
</AuthFrame>
