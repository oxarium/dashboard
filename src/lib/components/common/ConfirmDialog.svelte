<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { describeError, hasCode } from '#lib/api/errors.js';
	import { onceMfaEnabled } from '#lib/features/account/mfa.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import FormError from './FormError.svelte';

	/**
	 * Confirmation for destructive, irreversible or production-changing actions only. Focus starts on "Cancel",
	 * errors stay inside the dialog so nothing is lost.
	 */
	let {
		open = $bindable(false),
		title,
		description,
		confirmLabel,
		tone = 'danger',
		onConfirm,
		children
	}: {
		open?: boolean;
		title: string;
		description?: string;
		confirmLabel: string;
		/** `default` for a step that matters but destroys nothing (promote, restart). */
		tone?: 'danger' | 'default';
		onConfirm: () => Promise<unknown>;
		children?: Snippet;
	} = $props();

	let pending = $state(false);
	let error = $state<string>();
	let cancelRef = $state<HTMLButtonElement | null>(null);

	$effect(() => {
		if (open) error = undefined;
	});

	async function confirm() {
		pending = true;
		error = undefined;
		try {
			await onConfirm();
			open = false;
		} catch (err) {
			error = describeError(err);
			// Turned on two-step verification in the dialog on top: this message is stale now.
			if (hasCode(err, 'mfa_setup_required')) onceMfaEnabled(() => (error = undefined));
		} finally {
			pending = false;
		}
	}
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Content
		onOpenAutoFocus={(event) => {
			event.preventDefault();
			cancelRef?.focus();
		}}
	>
		<AlertDialog.Header>
			<AlertDialog.Title>{title}</AlertDialog.Title>
			{#if description}
				<AlertDialog.Description>{description}</AlertDialog.Description>
			{/if}
		</AlertDialog.Header>
		{@render children?.()}
		<FormError message={error} />
		<AlertDialog.Footer>
			<AlertDialog.Cancel bind:ref={cancelRef} disabled={pending}>
				{m.action_cancel()}
			</AlertDialog.Cancel>
			<Button
				variant={tone === 'danger' ? 'destructive-solid' : 'default'}
				disabled={pending}
				onclick={confirm}
			>
				{pending ? m.state_working() : confirmLabel}
			</Button>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
