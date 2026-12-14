<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import { meQuery } from '#lib/features/workspace/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { Dialog } from 'bits-ui';
	import SignInForm from './SignInForm.svelte';
	import { clearClientState } from './session.js';
	import { sessionPanel } from './session-panel.svelte.js';

	/**
	 * Over a page whose session ended: sign in again, and the page is back as it was, a
	 * half-filled form included. It covers the page whole, because nobody is signed in while it
	 * is up. Someone else signing in starts from an empty app instead.
	 */
	type Me = { account: { id: string; email: string } };
	const was = queryClient.getQueryData<Me>(keys.me)?.account;
	let email = $state(was?.email ?? '');
	let mfa = $state(false);

	async function done() {
		const me = await queryClient.fetchQuery({ ...meQuery(), staleTime: 0 });
		if (me.account.id !== was?.id) {
			clearClientState();
			window.location.assign(to.home());
			return;
		}
		sessionPanel.open = false;
		// What failed while nobody was signed in loads again; what was typed is untouched.
		void queryClient.invalidateQueries();
	}
</script>

<Dialog.Root open>
	<Dialog.Portal>
		<Dialog.Content
			data-testid="session-panel"
			class="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-canvas px-(--edge) py-10 outline-none"
			escapeKeydownBehavior="ignore"
			interactOutsideBehavior="ignore"
		>
			<div class="w-full max-w-[22.5rem]">
				<Dialog.Title class="mb-7 text-3xl font-semibold">
					{mfa ? m.login_mfa_title() : m.session_ended_title()}
				</Dialog.Title>
				<SignInForm bind:email bind:mfa ids="session-" ondone={done} />
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
