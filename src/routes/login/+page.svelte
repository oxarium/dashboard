<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import AuthFrame from '#lib/components/common/AuthFrame.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { SignInMethod } from '#lib/features/auth/api.js';
	import CloudSignIn from '#lib/features/auth/CloudSignIn.svelte';
	import SignInForm from '#lib/features/auth/SignInForm.svelte';
	import { safeNext } from '#lib/features/auth/redirect.js';
	import { metaQuery } from '#lib/features/workspace/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { resolvePath } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';

	let mfa = $state(false);
	const next = $derived(safeNext(page.url.searchParams.get('next')));

	// On the cloud an account signs in (and up) with GitHub, Google or an emailed link; the
	// password form is for the accounts that have one. A self-hosted server has only that form.
	const meta = createQuery(() => metaQuery());
	const methods = $derived<readonly SignInMethod[]>(meta.data?.sign_in_methods ?? ['password']);
	const passwordless = $derived(methods.some((method) => method !== 'password'));
	let withPassword = $state(false);

	/** Why a GitHub or Google sign-in came back here (`/login#error=<code>`), or a link ran out. */
	const FAILED: Record<string, () => string> = {
		oauth_denied: m.login_error_oauth_denied,
		oauth_failed: m.login_error_oauth_failed,
		email_unverified: m.login_error_email_unverified,
		signups_closed: m.login_error_signups_closed,
		link_expired: m.login_error_link_expired
	};
	const failed = $derived(FAILED[new URLSearchParams(page.url.hash.slice(1)).get('error') ?? '']);

	async function finish() {
		await queryClient.resetQueries({ queryKey: keys.me });
		await goto(resolvePath(next), { replace: true });
	}
</script>

<AuthFrame title={mfa ? m.login_mfa_title() : m.login_title()}>
	{#if passwordless && !withPassword}
		<CloudSignIn
			{methods}
			{next}
			notice={page.url.searchParams.get('expired') === '1' ? m.login_session_expired() : ''}
			error={failed?.() ?? ''}
			onpassword={methods.includes('password') ? () => (withPassword = true) : undefined}
		/>
	{:else}
		<SignInForm
			bind:mfa
			notice={page.url.searchParams.get('expired') === '1' ? m.login_session_expired() : ''}
			ondone={finish}
		/>
		{#if passwordless && !mfa}
			<Button
				variant="link"
				class="mt-4 flex justify-self-center"
				onclick={() => (withPassword = false)}
			>
				{m.login_other_ways()}
			</Button>
		{/if}
	{/if}
</AuthFrame>
