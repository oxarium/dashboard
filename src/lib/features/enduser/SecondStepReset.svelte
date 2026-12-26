<script lang="ts">
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';

	/**
	 * For somebody who lost their device. The password goes too unless it is kept: whoever knows it
	 * and talks support into this would be in. What else goes, and whether anything is left to come
	 * in with, stands there before the click.
	 */
	let {
		email,
		hasPassword,
		personPassword = false,
		recoverable,
		reset
	}: {
		email: string;
		hasPassword: boolean;
		/** Their password for the workspace's sign-in page goes along. */
		personPassword?: boolean;
		/** A confirmed address or a provider lets them in again. */
		recoverable: boolean;
		reset: (keepPassword: boolean) => Promise<{ way_left: boolean }>;
	} = $props();

	const id = $props.id();
	let open = $state(false);
	let password = $state(true);
	const nothingLeft = $derived(!recoverable && (password || !hasPassword));

	async function run() {
		const { way_left } = await reset(!password);
		if (way_left) toast.success(m.acct_step_reset_done({ email }));
		else toast.warning(m.acct_step_reset_nothing_left({ email }));
	}
</script>

<Button
	variant="outline"
	onclick={() => {
		password = true;
		open = true;
	}}
>
	{m.acct_step_reset()}
</Button>

<ConfirmDialog
	bind:open
	title={m.acct_step_reset_title({ email })}
	description={m.acct_step_reset_body()}
	confirmLabel={m.acct_step_reset_confirm()}
	onConfirm={run}
>
	{#if hasPassword || personPassword}
		<div class="flex items-start gap-3">
			<div class="grid flex-1 gap-0.5">
				<span id="{id}-password" class="text-sm font-medium">{m.acct_step_reset_password()}</span>
				<span id="{id}-why" class="text-[13px] text-gray-11">
					{m.acct_step_reset_password_why()}
				</span>
			</div>
			<Switch
				checked={password}
				labelledby="{id}-password"
				describedby="{id}-why"
				onchange={(next) => (password = next)}
			/>
		</div>
	{/if}
	{#if personPassword && password}
		<p class="text-[13px] text-gray-11">{m.acct_step_reset_person()}</p>
	{/if}
	{#if nothingLeft}
		<p class="text-sm text-danger-text">{m.acct_step_reset_no_way()}</p>
	{/if}
</ConfirmDialog>
