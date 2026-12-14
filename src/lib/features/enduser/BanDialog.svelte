<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/** Banning names the person and records why: the reason stays with the account. */
	let {
		open = $bindable(false),
		email,
		onBan
	}: { open?: boolean; email: string; onBan: (reason: string) => Promise<unknown> } = $props();

	let reason = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (!open) return;
		reason = '';
		form.error = undefined;
		form.fields = {};
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const text = reason.trim();
		if (!form.setFields(text ? {} : { reason: m.field_required() })) return;
		await form.run(async () => {
			await onBan(text);
			open = false;
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-4">
			<Dialog.Header>
				<Dialog.Title class="wrap-anywhere">{m.enduser_ban_title({ email })}</Dialog.Title>
				<Dialog.Description>{m.enduser_ban_body()}</Dialog.Description>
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
