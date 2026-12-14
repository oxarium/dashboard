<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import AuthFrame from '#lib/components/common/AuthFrame.svelte';
	import SignInForm from '#lib/features/auth/SignInForm.svelte';
	import { safeNext } from '#lib/features/auth/redirect.js';
	import { m } from '#lib/paraglide/messages.js';
	import { resolvePath } from '#lib/routes.js';

	let mfa = $state(false);
	const next = $derived(safeNext(page.url.searchParams.get('next')));

	async function finish() {
		await queryClient.resetQueries({ queryKey: keys.me });
		await goto(resolvePath(next), { replace: true });
	}
</script>

<AuthFrame title={mfa ? m.login_mfa_title() : m.login_title()}>
	<SignInForm
		bind:mfa
		notice={page.url.searchParams.get('expired') === '1' ? m.login_session_expired() : ''}
		ondone={finish}
	/>
</AuthFrame>
