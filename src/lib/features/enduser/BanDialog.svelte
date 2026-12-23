<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { getLocale } from '#lib/i18n/locale.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Banning names the account and where it applies, records why, and says for how long: the reason
	 * stays with the account, the ban ends by itself unless it is until lifted.
	 */
	let {
		open = $bindable(false),
		email,
		body,
		onBan
	}: {
		open?: boolean;
		email: string;
		/** What the ban does, and where: one project, or every one. */
		body: string;
		onBan: (reason: string, until: string | null) => Promise<unknown>;
	} = $props();

	type Length = '1d' | '7d' | '30d' | 'date' | 'forever';
	const LENGTHS = ['1d', '7d', '30d', 'date', 'forever'] as const;
	const LENGTH: Record<Length, () => string> = {
		'1d': m.acct_ban_1d,
		'7d': m.acct_ban_7d,
		'30d': m.acct_ban_30d,
		date: m.acct_ban_date,
		forever: m.acct_ban_forever
	};
	const DAYS: Partial<Record<Length, number>> = { '1d': 1, '7d': 7, '30d': 30 };

	let reason = $state('');
	let length = $state<Length>('7d');
	let date = $state('');
	// The earliest end a date can give: tomorrow, in the browser's own calendar.
	const tomorrow = () => {
		const day = new Date();
		day.setDate(day.getDate() + 1);
		return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
	};
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (!open) return;
		reason = '';
		length = '7d';
		date = '';
		form.error = undefined;
		form.fields = {};
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const text = reason.trim();
		const errors: Record<string, string> = {};
		if (!text) errors.reason = m.field_required();
		if (length === 'date' && (!date || date < tomorrow())) errors.until = m.acct_ban_date_past();
		if (!form.setFields(errors)) return;
		const days = DAYS[length];
		// A date ends at the start of that day, where the admin is.
		const until =
			days !== undefined
				? new Date(Date.now() + days * 86_400_000).toISOString()
				: length === 'date'
					? new Date(`${date}T00:00:00`).toISOString()
					: null;
		await form.run(async () => {
			await onBan(text, until);
			open = false;
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-4">
			<Dialog.Header>
				<Dialog.Title class="wrap-anywhere">{m.enduser_ban_title({ email })}</Dialog.Title>
				<Dialog.Description>{body}</Dialog.Description>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field id="ban-reason" label={m.enduser_ban_reason()} error={form.fields.reason}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={reason}
						maxlength={200}
						autocomplete="off"
						oninput={() => form.clear('reason')}
					/>
				{/snippet}
			</Field>
			<div class="grid gap-4 sm:grid-cols-2">
				<div class="grid gap-1.5">
					<span class="text-sm font-medium" aria-hidden="true">{m.acct_ban_for()}</span>
					<Select.Root
						type="single"
						value={length}
						onValueChange={(next) => {
							length = next as Length;
							form.clear('until');
						}}
					>
						<Select.Trigger aria-label={m.acct_ban_for()}>{LENGTH[length]()}</Select.Trigger>
						<Select.Content>
							{#each LENGTHS as option (option)}
								<Select.Item value={option} label={LENGTH[option]()}>
									{LENGTH[option]()}
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				{#if length === 'date'}
					<Field id="ban-until" label={m.acct_ban_until()} error={form.fields.until}>
						{#snippet children(props)}
							<Input
								{...props}
								type="date"
								lang={getLocale()}
								min={tomorrow()}
								bind:value={date}
								oninput={() => form.clear('until')}
							/>
						{/snippet}
					</Field>
				{/if}
			</div>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" variant="destructive" disabled={form.pending}>
					{m.enduser_ban()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
