<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { instanceKeys } from './backups';
	import StorageOff from './StorageOff.svelte';
	import { putStorage, storageQuery, text, type StorageInput } from './settings';

	/**
	 * The bucket the installation's backups go to (the `storage` settings group). Set in the
	 * server's environment it is read-only here. A server that keeps them itself says for how long
	 * and offers a bucket: somebody chose that at the install, so no colour of trouble.
	 */
	let {
		open = $bindable(false),
		alone = false
	}: {
		open?: boolean;
		/** No backup card beside it to lead here: without a bucket it says so itself. */
		alone?: boolean;
	} = $props();

	const storage = createQuery(() => storageQuery());
	const setting = $derived(storage.data);
	const fixed = $derived(setting?.source === 'environment');
	const set = $derived(setting !== undefined && setting.source !== 'unset');
	const onServer = $derived(setting?.source === 'server');
	// What the form edits: the server's own storage is no bucket to change.
	const stored = $derived(onServer ? undefined : setting);

	let values = $state<StorageInput>({
		endpoint: '',
		region: '',
		bucket: '',
		prefix: '',
		force_path_style: false,
		access_key_id: '',
		secret_access_key: ''
	});
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	// A fresh form each time it opens, filled with what is stored.
	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			values = {
				endpoint: text(stored, 'endpoint'),
				region: text(stored, 'region'),
				bucket: text(stored, 'bucket'),
				prefix: text(stored, 'prefix'),
				force_path_style: stored?.values.force_path_style === true,
				access_key_id: text(stored, 'access_key_id'),
				secret_access_key: ''
			};
			form.fields = {};
			form.error = undefined;
		}
		wasOpen = open;
	});

	const FIELDS = [
		['endpoint', m.storage_endpoint, 'https://s3.example.com', 512],
		['region', m.storage_region, 'auto', 64],
		['bucket', m.storage_bucket, 'oxarium-backups', 63],
		['prefix', m.storage_prefix, 'platform/', 256],
		['access_key_id', m.storage_access_key, '', 256]
	] as const;

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		if (!/^https?:\/\/\S+$/.test(values.endpoint.trim()))
			errors.endpoint = m.storage_endpoint_invalid();
		for (const key of ['region', 'bucket', 'access_key_id'] as const)
			if (!values[key].trim()) errors[key] = m.field_required();
		if (!values.secret_access_key && stored?.secrets.secret_access_key !== 'set')
			errors.secret_access_key = m.field_required();
		if (!form.setFields(errors)) return;
		const { secret_access_key, ...rest } = values;
		await form.run(
			async () => {
				const next = await putStorage({
					...rest,
					endpoint: rest.endpoint.trim(),
					region: rest.region.trim(),
					bucket: rest.bucket.trim(),
					prefix: rest.prefix.trim(),
					access_key_id: rest.access_key_id.trim(),
					...(secret_access_key ? { secret_access_key } : {})
				});
				queryClient.setQueryData(instanceKeys.setting('storage'), next);
				void queryClient.invalidateQueries({ queryKey: instanceKeys.backups });
				open = false;
				toast.success(m.storage_saved());
			},
			{
				onError: (error) => {
					// The live check wrote nothing: the bucket or its keys are wrong.
					// A plain http:// bucket on the internet comes back at its field (`https_required`).
					// The raw problem: its copy is registered with billing, which this page need not load.
					if (error.problem !== 'connection_check_failed') return false;
					form.error = m.storage_check_failed();
					return true;
				}
			}
		);
	}
</script>

<!-- Without a bucket the backup's own line leads here ("Set up storage"): no card says it again,
     unless there is no backup card. -->
{#if alone && storage.isSuccess && !set}
	<StorageOff what="backups" onsetup={() => (open = true)} />
{:else if !storage.isSuccess || set}
	<Card title={m.storage_title()} flush class="min-w-0">
		{#snippet actions()}
			{#if setting && !fixed}
				<Button variant="outline" size="sm" onclick={() => (open = true)}>
					{onServer ? m.storage_set_bucket() : m.storage_change()}
				</Button>
			{/if}
		{/snippet}
		{#if storage.isPending}
			<div class="px-5"><RowsSkeleton rows={2} columns={2} /></div>
		{:else if storage.isError}
			<div class="p-5"><QueryError error={storage.error} retry={() => storage.refetch()} /></div>
		{:else if onServer}
			<p class="px-5 py-4 text-sm" data-testid="storage-on-server">
				{m.storage_on_server({ days: Number(setting?.values.pitr_days) })}
			</p>
		{:else}
			<ul class="rows" data-testid="storage">
				<li class="row gap-3">
					<span class="text-gray-11">{m.storage_bucket()}</span>
					<code class="min-w-0 flex-1 truncate text-right font-mono text-[13px]">
						{text(setting, 'bucket')}{text(setting, 'prefix') ? `/${text(setting, 'prefix')}` : ''}
					</code>
				</li>
				<li class="row gap-3">
					<span class="text-gray-11">{m.storage_endpoint()}</span>
					<code class="min-w-0 flex-1 truncate text-right font-mono text-[13px]">
						{text(setting, 'endpoint')}
					</code>
				</li>
				{#if fixed}
					<li class="row text-[13px] text-gray-11">{m.storage_from_env()}</li>
				{/if}
			</ul>
		{/if}
	</Card>
{/if}

<Dialog.Root bind:open>
	<Dialog.Content>
		<form bind:this={formEl} class="grid gap-4" onsubmit={save} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.storage_title()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#each FIELDS as [key, label, placeholder, max] (key)}
				<Field id="storage-{key}" label={label()} error={form.fields[key]}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={values[key]}
							{placeholder}
							maxlength={max}
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							class="font-mono text-[13px]"
							oninput={() => form.clear(key)}
						/>
					{/snippet}
				</Field>
			{/each}
			<Field id="storage-secret" label={m.storage_secret()} error={form.fields.secret_access_key}>
				{#snippet children(props)}
					<Input
						{...props}
						type="password"
						bind:value={values.secret_access_key}
						placeholder={stored?.secrets.secret_access_key === 'set' ? m.wsauth_secret_kept() : ''}
						maxlength={256}
						autocomplete="new-password"
						class="font-mono text-[13px]"
						oninput={() => form.clear('secret_access_key')}
					/>
				{/snippet}
			</Field>
			<div class="flex items-center gap-3">
				<span id="storage-path-style" class="flex-1 text-sm font-medium">
					{m.storage_path_style()}
				</span>
				<Switch
					checked={values.force_path_style}
					labelledby="storage-path-style"
					onchange={(next) => (values.force_path_style = next)}
				/>
			</div>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_saving() : m.action_save()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
