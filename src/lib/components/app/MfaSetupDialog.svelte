<script lang="ts">
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import TotpSetup from '#lib/features/account/TotpSetup.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';

	/**
	 * Opened when a change was refused with `mfa_setup_required`. It sits on top of the page, so
	 * whatever was typed underneath stays as it is; after setup the person just tries again.
	 */
	let { open = $bindable(false) }: { open?: boolean } = $props();

	function enabled() {
		open = false;
		toast.success(m.mfa_enabled_retry());
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{m.mfa_title()}</Dialog.Title>
			<Dialog.Description>{m.mfa_required_reason()}</Dialog.Description>
		</Dialog.Header>
		{#if open}
			<TotpSetup autostart onenabled={enabled} />
		{/if}
	</Dialog.Content>
</Dialog.Root>
