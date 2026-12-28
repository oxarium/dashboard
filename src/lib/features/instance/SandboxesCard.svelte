<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import * as Select from '#lib/components/ui/select/index.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { CANNOT_SANDBOX } from '#lib/features/sandboxes/cannot-sandbox.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { instanceKeys } from './backups';
	import { putSandboxes, sandboxesQuery } from './settings';

	/** How much memory all sandboxes of this server have together (the `sandboxes` settings group). */
	const shell = useShell();
	const cannot = $derived(shell.cannotSandbox);
	/** Another amount changes nothing about these. */
	const fixed = $derived(
		cannot && cannot !== 'switched_off' && cannot !== 'too_small' ? cannot : undefined
	);
	const setting = createQuery(() => ({ ...sandboxesQuery(), enabled: !fixed }));
	const memory = $derived.by(() => {
		const value = setting.data?.values.memory_mb;
		return typeof value === 'number' ? String(value) : '';
	});

	const MIB = 1024 * 1024;
	const AMOUNTS = ['256', '512', '1024', '2048', '4096', '8192'];
	// What an operator has set by another way is among them.
	const offered = $derived(
		['', ...new Set([...AMOUNTS, memory])]
			.filter((value, i) => i === 0 || (value !== '' && value !== '0'))
			.sort((a, b) => Number(a) - Number(b))
	);
	const label = (value: string) =>
		value === ''
			? m.instance_sandboxes_auto()
			: value === '0'
				? m.deploys_sandboxes_off()
				: bytes(Number(value) * MIB);

	let saving = $state(false);
	let offOpen = $state(false);
	const save = async (value: string) =>
		queryClient.setQueryData(
			instanceKeys.setting('sandboxes'),
			await putSandboxes(value === '' ? null : Number(value))
		);
	async function choose(value: string) {
		if (value === '0') {
			offOpen = true;
			return;
		}
		saving = true;
		try {
			await save(value);
			toast.success(m.instance_sandboxes_saved());
		} catch (error) {
			toastFailure(error);
		} finally {
			saving = false;
		}
	}
</script>

<Card title={m.sandboxes_title()} flush class="min-w-0">
	{#if fixed}
		<p class="p-5 text-sm text-gray-11">{CANNOT_SANDBOX[fixed]()}</p>
	{:else if setting.isPending}
		<div class="px-5"><RowsSkeleton rows={1} columns={2} /></div>
	{:else if setting.isError}
		<div class="p-5"><QueryError error={setting.error} retry={() => setting.refetch()} /></div>
	{:else}
		{@const env = setting.data.source === 'environment'}
		<div class="grid gap-1.5 px-5 py-3">
			<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
				<span id="instance-sandboxes" class="min-w-40 flex-1 text-sm">
					{m.instance_sandboxes_memory()}
				</span>
				<!-- Asked first before it is off: the choice shows what is saved. -->
				<Select.Root type="single" bind:value={() => memory, choose} disabled={env || saving}>
					<Select.Trigger class="w-auto" aria-labelledby="instance-sandboxes">
						{label(memory)}
					</Select.Trigger>
					<Select.Content>
						{#each [...offered, '0'] as value (value)}
							<Select.Item {value} label={label(value)}>{label(value)}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>
			{#if cannot === 'too_small'}
				<p class="text-[13px] text-warning-text">{CANNOT_SANDBOX.too_small()}</p>
			{/if}
			{#if env}<p class="text-[13px] text-gray-11">{m.storage_from_env()}</p>{/if}
		</div>
	{/if}
</Card>

<ConfirmDialog
	bind:open={offOpen}
	title={m.instance_sandboxes_off_title()}
	description={m.instance_sandboxes_off_text()}
	confirmLabel={m.deploys_sandboxes_turn_off()}
	onConfirm={async () => {
		await save('0');
		toast.success(m.instance_sandboxes_saved());
	}}
/>
