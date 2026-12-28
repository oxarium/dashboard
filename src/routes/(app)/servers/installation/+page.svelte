<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import AttemptsCard from '#lib/features/instance/AttemptsCard.svelte';
	import BackupCard from '#lib/features/instance/BackupCard.svelte';
	import { backupsQuery } from '#lib/features/instance/backups.js';
	import RecoveryKeyCard from '#lib/features/instance/RecoveryKeyCard.svelte';
	import { releaseQuery } from '#lib/features/instance/release.js';
	import ReleaseCard from '#lib/features/instance/ReleaseCard.svelte';
	import SandboxesCard from '#lib/features/instance/SandboxesCard.svelte';
	import { storageQuery } from '#lib/features/instance/settings.js';
	import { signInQuery } from '#lib/features/instance/sign-in.js';
	import SignInNotice from '#lib/features/instance/SignInNotice.svelte';
	import StorageCard from '#lib/features/instance/StorageCard.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';

	/**
	 * The installation's own settings: its release, its backup, the recovery key and the bucket;
	 * above them, whose end users cannot sign in now. A server without the backups (`instance_backups`) still
	 * keeps its bucket here. The key comes with the bucket: one that keeps the backups itself has it
	 * on the same disk, so its page has the state and the attempts, each across the page.
	 */
	const shell = useShell();
	const backed = $derived(shell.has('instance_backups'));
	const backups = createQuery(() => ({
		...backupsQuery(),
		enabled: backed
	}));
	const storage = createQuery(() => storageQuery());
	const signIn = createQuery(() => ({ ...signInQuery(), enabled: shell.has('auth') }));
	const release = createQuery(() => ({
		...releaseQuery(),
		enabled: shell.has('instance_release')
	}));
	// All are read each time: a query tells the page only of what the page has read of it.
	const waiting = $derived(
		[backups.isPending, storage.isPending, signIn.isLoading, release.isLoading].includes(true)
	);
	// Once shown it stays: a question that got no answer counts as loading when it is asked again.
	let shown = $state(false);
	$effect.pre(() => {
		if (!waiting) shown = true;
	});
	let storageOpen = $state(false);
	const onServer = $derived(storage.data?.source === 'server');
	/** Of a server that has them, or knows why it does not. */
	const sandboxes = $derived(shell.has('sandboxes') || shell.cannotSandbox !== undefined);
	// With attempts the state runs across the page and the key and the bucket stand beside the
	// attempts; without, beside the state.
	const attempts = $derived((backups.data?.data.length ?? 0) > 0);
</script>

<PageHeader title={m.nav_installation()} />

{#if signIn.data}<SignInNotice signIn={signIn.data} />{/if}
{#if !backed}
	<div class="grid gap-6">
		<StorageCard bind:open={storageOpen} alone />
		{#if sandboxes}<SandboxesCard />{/if}
	</div>
{:else if !shown}
	<!-- These answers decide what stands where: nothing moves once it is there. -->
	<div class="rounded-lg border border-line bg-sheet p-5">
		<RowsSkeleton rows={6} columns={4} />
	</div>
{:else}
	{#if release.data}
		<div class="mb-6"><ReleaseCard release={release.data} /></div>
	{/if}
	<!-- The state first, then the key and the bucket, then the attempts (on a wide screen the key
	     and the bucket stand beside them). -->
	<div
		class={[
			'grid items-start gap-6',
			!onServer && 'lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]'
		]}
	>
		<div class={['grid min-w-0 gap-6', attempts && !onServer && 'lg:col-span-2']}>
			{#if backups.isError}
				<QueryError error={backups.error} retry={() => backups.refetch()} />
			{:else if backups.data}
				<BackupCard
					backups={backups.data}
					days={onServer ? Number(storage.data?.values.pitr_days) : undefined}
					onstorage={() => (storageOpen = true)}
				/>
			{:else}
				<!-- It failed and is asked again. -->
				<Card title={m.backup_title()} flush class="min-w-0">
					<div class="px-5"><RowsSkeleton rows={1} /></div>
				</Card>
			{/if}
			{#if sandboxes && onServer}<SandboxesCard />{/if}
		</div>
		<!-- On the server itself only the form is left of it, which opens over the page. -->
		<div
			class={onServer
				? 'hidden'
				: ['grid min-w-0 gap-6 lg:col-start-2', attempts && 'lg:row-start-2']}
		>
			{#if backups.data && !onServer}
				<RecoveryKeyCard backups={backups.data} />
			{/if}
			<StorageCard bind:open={storageOpen} />
			{#if sandboxes && !onServer}<SandboxesCard />{/if}
		</div>
		{#if backups.data && attempts}
			<div class={['min-w-0', !onServer && 'lg:col-start-1 lg:row-start-2']}>
				<AttemptsCard backups={backups.data} />
			</div>
		{/if}
	</div>
{/if}
