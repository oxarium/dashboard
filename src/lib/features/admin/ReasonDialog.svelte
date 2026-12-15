<script lang="ts">
	import { describeError, hasCode } from '#lib/api/errors.js';
	import FormError from '#lib/components/common/FormError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { onceMfaEnabled } from '#lib/features/account/mfa.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * An operator's change to someone else's project or account (admin.md): it always carries a
	 * reason for the audit log. A destructive one also needs `name` typed exactly.
	 */
	let {
		open = $bindable(false),
		title,
		description,
		name,
		confirmLabel,
		tone = 'danger',
		onConfirm
	}: {
		open?: boolean;
		title: string;
		description: string;
		/** Typed exactly to unlock the button. Absent: a reason is enough. */
		name?: string;
		confirmLabel: string;
		tone?: 'danger' | 'default';
		onConfirm: (reason: string) => Promise<unknown>;
	} = $props();

	const REASON_MAX = 500;
	let typed = $state('');
	let reason = $state('');
	let pending = $state(false);
	let error = $state<string>();
	const ready = $derived(
		(name === undefined || typed === name) &&
			reason.trim().length > 0 &&
			reason.trim().length <= REASON_MAX
	);

	$effect(() => {
		if (!open) {
			typed = '';
			reason = '';
			error = undefined;
		}
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!ready || pending) return;
		pending = true;
		error = undefined;
		try {
			await onConfirm(reason.trim());
			open = false;
		} catch (err) {
			error = describeError(err);
			if (hasCode(err, 'mfa_setup_required')) onceMfaEnabled(() => (error = undefined));
		} finally {
			pending = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<form class="grid gap-4" onsubmit={submit}>
			<Dialog.Header>
				<Dialog.Title class="wrap-anywhere">{title}</Dialog.Title>
				<Dialog.Description>{description}</Dialog.Description>
			</Dialog.Header>
			<div class="grid gap-2">
				<Label for="admin-reason">{m.admin_reason()}</Label>
				<Textarea id="admin-reason" bind:value={reason} maxlength={REASON_MAX} rows={3} />
			</div>
			{#if name !== undefined}
				<div class="grid gap-2">
					<Label for="admin-confirm" class="wrap-anywhere">{m.confirm_type_name({ name })}</Label>
					<Input
						id="admin-confirm"
						bind:value={typed}
						autocomplete="off"
						spellcheck={false}
						autocapitalize="off"
					/>
				</div>
			{/if}
			<FormError message={error} />
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button
					type="submit"
					variant={tone === 'danger' ? 'destructive-solid' : 'default'}
					disabled={!ready || pending}
				>
					{pending ? m.state_working() : confirmLabel}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
