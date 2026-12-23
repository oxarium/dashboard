<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { accountByEmail, createAccount, type Account } from './accounts';

	/**
	 * Adds an account to the project: by default an invitation (the person chooses how to sign in),
	 * or at once without a mail, which vouches for the address, with a password if one is given.
	 */
	let {
		open = $bindable(false),
		projectId,
		userHref,
		minPassword = 10,
		onAdded
	}: {
		open?: boolean;
		projectId: string;
		/** The project's shortest password (`api_auth.password_min_length`). */
		minPassword?: number;
		/** The page of an account of this project. */
		userHref: (id: string) => string;
		onAdded: (account: Account, invited: boolean) => void;
	} = $props();

	// Only the length is checked here; the server checks the rest (common ones, the address).
	const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
	const CHOICES = ['invite', 'direct'] as const;
	type Choice = (typeof CHOICES)[number];
	const CHOICE: Record<Choice, { title: () => string; body: () => string }> = {
		invite: { title: m.enduser_add_invite, body: m.enduser_add_invite_body },
		direct: { title: m.enduser_add_direct, body: m.enduser_add_direct_body }
	};

	let email = $state('');
	let choice = $state<Choice>('invite');
	let password = $state('');
	/** The account that already has this address, for the link beside the field. */
	let taken = $state<Account | null>(null);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (!open) return;
		email = '';
		choice = 'invite';
		password = '';
		taken = null;
		form.error = undefined;
		form.fields = {};
	});

	/** 20 characters from letters and digits that are not confused with one another. */
	function generate() {
		const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
		const bytes = crypto.getRandomValues(new Uint32Array(20));
		password = Array.from(bytes, (n) => alphabet[n % alphabet.length]).join('');
		form.clear('password');
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const address = email.trim();
		const errors: Record<string, string> = {};
		if (!address) errors.email = m.field_required();
		else if (!EMAIL_PATTERN.test(address)) errors.email = m.field_email_invalid();
		if (choice === 'direct' && password && password.length < minPassword)
			errors.password = m.enduser_add_password_short({ count: minPassword });
		taken = null;
		if (!form.setFields(errors)) return;
		const invite = choice === 'invite';
		await form.run(
			async () => {
				const account = await createAccount(projectId, {
					email: address,
					invite,
					...(invite || !password ? {} : { password })
				});
				open = false;
				onAdded(account, invite);
			},
			{
				onError: (error) => {
					if (error.code !== 'email_taken') return false;
					// Only this project's account is ever named; the field says so, with a way to it.
					form.fields = { email: m.enduser_add_taken() };
					void accountByEmail(projectId, address)
						.then((found) => (taken = found ?? null))
						.catch(() => undefined);
					return true;
				}
			}
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{m.enduser_add()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<div class="grid gap-1.5">
				<Field id="add-user-email" label={m.field_email()} error={form.fields.email}>
					{#snippet children(props)}
						<Input
							{...props}
							type="email"
							bind:value={email}
							maxlength={254}
							autocomplete="off"
							spellcheck={false}
							oninput={() => {
								form.clear('email');
								taken = null;
							}}
						/>
					{/snippet}
				</Field>
				{#if taken && form.fields.email}
					<a
						href={userHref(taken.id)}
						class="w-fit rounded text-sm text-accent-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						data-testid="add-user-taken"
					>
						{m.enduser_add_taken_open()}
					</a>
				{/if}
			</div>
			<fieldset class="grid gap-2">
				<legend class="sr-only">{m.enduser_add_how()}</legend>
				{#each CHOICES as option (option)}
					<label
						class={cn(
							'grid cursor-pointer gap-0.5 rounded-lg border px-3.5 py-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
							choice === option
								? 'border-accent-line bg-accent-subtle'
								: 'border-line bg-card hover:bg-gray-2'
						)}
					>
						<input
							type="radio"
							name="add-user-how"
							value={option}
							checked={choice === option}
							class="sr-only"
							onchange={() => {
								choice = option;
								form.clear('password');
							}}
						/>
						<span class={cn('text-sm font-medium', choice === option && 'text-accent-text')}>
							{CHOICE[option].title()}
						</span>
						<span class="text-sm text-gray-11">{CHOICE[option].body()}</span>
					</label>
				{/each}
			</fieldset>
			{#if choice === 'direct'}
				<Field id="add-user-password" label={m.enduser_add_password()} error={form.fields.password}>
					{#snippet children(props)}
						<div class="flex gap-2">
							<div class="min-w-0 flex-1">
								<PasswordInput
									{...props}
									bind:value={password}
									autocomplete="new-password"
									maxlength={128}
									oninput={() => form.clear('password')}
								/>
							</div>
							<Button type="button" variant="outline" onclick={generate}>
								{m.enduser_add_generate()}
							</Button>
						</div>
					{/snippet}
				</Field>
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{choice === 'invite' ? m.enduser_add_send() : m.enduser_add()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
