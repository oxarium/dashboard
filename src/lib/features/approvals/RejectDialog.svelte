<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '#lib/paraglide/messages.js';

	let {
		open = $bindable(false),
		keyName,
		onconfirm
	}: { open?: boolean; keyName: string | null; onconfirm: (note: string) => void } = $props();

	let note = $state('');
	$effect(() => {
		if (!open) note = '';
	});

	function submit(event: SubmitEvent) {
		event.preventDefault();
		onconfirm(note);
		open = false;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<form class="grid gap-4" onsubmit={submit}>
			<Dialog.Header>
				<Dialog.Title>
					{keyName
						? m.approvals_reject_title({ key: keyName })
						: m.approvals_reject_title_generic()}
				</Dialog.Title>
			</Dialog.Header>
			<Field id="reject-note" label={m.approvals_note_optional()}>
				{#snippet children(props)}
					<Textarea {...props} bind:value={note} rows={3} maxlength={500} />
				{/snippet}
			</Field>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" variant="destructive-solid">{m.approvals_reject()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
