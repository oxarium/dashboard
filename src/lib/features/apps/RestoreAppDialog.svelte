<script lang="ts">
	import FormError from '#lib/components/common/FormError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { dateTime, listOf } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import {
		comingBack,
		restoreProblem,
		type AppBackup,
		type AppData,
		type DiskHolder,
		type RestoreVersion
	} from './backups';

	/**
	 * Back to one of the app's backups. Nothing is typed to confirm it: what the app has now stays
	 * for a day. Which version of it runs then is asked only when it is another one by now, and what
	 * does not come back is said before, not after.
	 */
	let {
		open = $bindable(false),
		holder,
		name,
		backup,
		now,
		serving,
		lost = false,
		database,
		onstarted
	}: {
		open?: boolean;
		holder: DiskHolder;
		name: string;
		backup: AppBackup;
		/** The app's disks and databases as they are now. */
		now: AppData;
		/** The deployment that serves. */
		serving: string | null;
		/** The disks went with a lost server: there are none of now to keep. */
		lost?: boolean;
		/** Where the shared Postgres has backups of its own. */
		database: ResolvedPathname | undefined;
		onstarted: () => unknown;
	} = $props();

	const time = $derived(dateTime(backup.moment ?? backup.created_at));
	const other = $derived(backup.deployment_id !== null && backup.deployment_id !== serving);
	const coming = $derived(comingBack(backup, now));
	const VERSIONS: { value: RestoreVersion; label: () => string }[] = [
		{ value: 'then', label: m.app_restore_version_then },
		{ value: 'now', label: m.app_restore_version_now }
	];

	let version = $state<RestoreVersion>('then');
	let pending = $state(false);
	let problem = $state<string>();
	$effect(() => {
		if (!open) return;
		untrack(() => {
			version = 'then';
			problem = undefined;
		});
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending) return;
		pending = true;
		problem = undefined;
		try {
			const started = await holder.restore(backup.id, other ? version : 'now');
			if (!started) toast.info(m.db_change_pending());
			open = false;
			await onstarted();
		} catch (error) {
			problem = restoreProblem(error);
		} finally {
			pending = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form class="grid gap-4" onsubmit={submit} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.app_restore_title({ name })}</Dialog.Title>
				<Dialog.Description>
					{(lost ? m.app_restore_text_lost : m.app_restore_text)({ what: coming.what, time })}
				</Dialog.Description>
			</Dialog.Header>

			{#if other}
				<fieldset class="grid gap-1.5">
					<legend class="mb-1.5 text-sm font-medium">{m.app_restore_version()}</legend>
					{#each VERSIONS as option (option.value)}
						<label
							class="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm has-checked:border-accent-line has-checked:bg-accent-subtle has-focus-visible:ring-2 has-focus-visible:ring-ring"
						>
							<input
								type="radio"
								name="restore-version"
								value={option.value}
								checked={version === option.value}
								onchange={() => (version = option.value)}
							/>
							<span class="min-w-0 flex-1 font-medium">{option.label()}</span>
							{#if option.value === 'then'}
								<span class="rounded-full bg-gray-3 px-2 py-px text-xs text-gray-11">
									{m.db_restore_recommended()}
								</span>
							{/if}
						</label>
					{/each}
				</fieldset>
			{/if}

			{#if coming.databaseStays || backup.whole === false || coming.kept.length > 0}
				<div class="notice grid gap-1 text-sm">
					{#if backup.whole === false}<p>{m.app_backup_not_whole_note()}</p>{/if}
					{#if coming.kept.length > 0}
						<p>
							{(coming.kept.length === 1 ? m.app_restore_kept_one : m.app_restore_kept)({
								disks: listOf(coming.kept)
							})}
						</p>
					{/if}
					{#if coming.databaseStays}
						<p>
							{m.app_restore_database()}
							{#if database}
								<Button variant="link" href={database}>{m.app_restore_database_go()}</Button>
							{/if}
						</p>
					{/if}
				</div>
			{/if}

			<FormError message={problem} />
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={pending}>
					{pending ? m.state_working() : m.db_restore()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
