<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import {
		EMAIL_LINK_MINUTES,
		oauthStartUrl,
		requestEmailLink,
		type OAuthProvider,
		type SignInMethod
	} from '#lib/features/auth/api.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Signing in and signing up on the cloud are one screen: continue with GitHub or Google, or
	 * get a link by email. No password is asked for; an account that has one finds its form
	 * behind `onpassword`.
	 */
	let {
		methods,
		next,
		notice = '',
		error = '',
		onpassword
	}: {
		methods: readonly SignInMethod[];
		/** The console path to land on once signed in. */
		next: string;
		/** Why the person is here again (an ended session). */
		notice?: string;
		/** What went wrong with the last try (the provider said no, a link ran out). */
		error?: string;
		onpassword?: () => void;
	} = $props();

	const providers = $derived(
		(['github', 'google'] as const).filter((provider) => methods.includes(provider))
	);
	const LABEL: Record<OAuthProvider, () => string> = {
		github: m.login_continue_github,
		google: m.login_continue_google
	};

	let email = $state('');
	let sentTo = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	async function send(event: SubmitEvent) {
		event.preventDefault();
		const address = email.trim();
		if (!form.setFields(address ? {} : { email: m.field_required() })) return;
		await form.run(async () => {
			await requestEmailLink(address, next);
			sentTo = address;
		});
	}
</script>

{#if sentTo}
	<div role="status" class="grid gap-4">
		<p>{m.login_link_sent({ email: sentTo, minutes: EMAIL_LINK_MINUTES })}</p>
		<Button variant="outline" class="justify-self-start" onclick={() => (sentTo = '')}>
			{m.login_link_other_email()}
		</Button>
	</div>
{:else}
	<div class="grid gap-3">
		{#if notice}
			<p role="status" class="text-sm text-gray-11">{notice}</p>
		{/if}
		<FormError message={error} />
		{#each providers as provider (provider)}
			<Button
				href={oauthStartUrl(provider, next)}
				rel="external"
				variant="outline"
				size="lg"
				class="w-full"
				data-provider={provider}
			>
				{LABEL[provider]()}
			</Button>
		{/each}
		{#if methods.includes('email_link')}
			<form
				bind:this={formEl}
				class={['grid gap-3', providers.length > 0 && 'mt-3 border-t border-line pt-5']}
				onsubmit={send}
				novalidate
			>
				<FormError message={form.error} calm={form.calm} />
				<Field id="email" label={m.field_email()} error={form.fields.email}>
					{#snippet children(props)}
						<Input
							{...props}
							type="email"
							name="email"
							autocomplete="email"
							autocapitalize="off"
							spellcheck={false}
							required
							bind:value={email}
							oninput={() => form.clear('email')}
						/>
					{/snippet}
				</Field>
				<Button type="submit" size="lg" class="w-full" disabled={form.pending}>
					{form.pending ? m.state_sending() : m.login_link_send()}
				</Button>
			</form>
		{/if}
		{#if onpassword}
			<Button variant="link" class="mt-1 justify-self-center" onclick={onpassword}>
				{m.login_with_password()}
			</Button>
		{/if}
	</div>
{/if}
