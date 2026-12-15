<script lang="ts">
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { describeError, hasCode } from '#lib/api/errors.js';
	import { onceMfaEnabled } from '#lib/features/account/mfa.js';
	import { m } from '#lib/paraglide/messages.js';
	import FormError from './FormError.svelte';

	/** Irreversible deletion: the button unlocks only when the exact name is typed. */
	let {
		open = $bindable(false),
		title,
		description,
		name,
		confirmLabel,
		onConfirm,
		failure
	}: {
		open?: boolean;
		title: string;
		description: string;
		name: string;
		confirmLabel: string;
		onConfirm: (typed: string) => Promise<unknown>;
		/** The page's own words for a refusal it knows (e.g. a 409), else the general copy. */
		failure?: (error: unknown) => string | undefined;
	} = $props();

	let typed = $state('');
	let pending = $state(false);
	let error = $state<string>();
	const matches = $derived(typed === name);

	$effect(() => {
		if (!open) {
			typed = '';
			error = undefined;
		}
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!matches || pending) return;
		pending = true;
		error = undefined;
		try {
			await onConfirm(typed);
			open = false;
		} catch (err) {
			error = failure?.(err) ?? describeError(err);
			// Turned on two-step verification in the dialog on top: this message is stale now.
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
				<!-- Names can be long (hostnames up to 253 characters): wrap anywhere. -->
				<Dialog.Title class="wrap-anywhere">{title}</Dialog.Title>
				<Dialog.Description>{description}</Dialog.Description>
			</Dialog.Header>
			<div class="grid gap-2">
				<Label for="confirm-name" class="wrap-anywhere">{m.confirm_type_name({ name })}</Label>
				<Input
					id="confirm-name"
					bind:value={typed}
					autocomplete="off"
					spellcheck={false}
					autocapitalize="off"
				/>
			</div>
			<FormError message={error} />
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" variant="destructive-solid" disabled={!matches || pending}>
					{pending ? m.state_working() : confirmLabel}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
