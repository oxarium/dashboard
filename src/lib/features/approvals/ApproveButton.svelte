<script lang="ts">
	import type { Approval } from '#lib/api/types.js';
	import { Button, type ButtonVariant } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { patient } from '#lib/patient.js';
	import { askedDataApi } from './actions';
	import { approve } from './api';

	/**
	 * Approves a request at once. One that changes the Data API first shows what it changes and
	 * what it opens, and is approved from there.
	 */
	let {
		approval,
		variant = 'default',
		disabled = false,
		ondecide
	}: {
		approval: Approval;
		variant?: ButtonVariant;
		disabled?: boolean;
		/** Sends the decision and says how it went; the dialog hands over one that was sent. */
		ondecide: (decision: () => Promise<Approval>) => void;
	} = $props();

	const asked = $derived(askedDataApi(approval));
	const loadDialog = patient(() => import('#lib/features/data-api/ApproveDialog.svelte'), true);
	let wanted = $state(false);
	let open = $state(false);
</script>

<Button
	size="sm"
	{variant}
	{disabled}
	onpointerenter={asked ? loadDialog : undefined}
	onclick={() => {
		if (asked) wanted = open = true;
		else ondecide(() => approve(approval.id));
	}}
>
	{m.approvals_approve()}
</Button>
{#if asked && wanted}
	{#await loadDialog() then { default: ApproveDialog }}
		<ApproveDialog
			bind:open
			{approval}
			{asked}
			onapproved={(decided) => ondecide(() => Promise.resolve(decided))}
		/>
	{/await}
{/if}
