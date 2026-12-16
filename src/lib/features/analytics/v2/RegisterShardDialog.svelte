<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { PIN, registerShard, shardUrlValid, v2Keys } from './api';

	/**
	 * A new `oxa-analytics` shard in the map. A TCP shard's token is shown once, here; it goes
	 * into the shard's OXA_ANALYTICS_TOKEN_FILE. A socket shard gets none.
	 */
	let { open = $bindable(false) }: { open?: boolean } = $props();

	const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
	let name = $state('');
	let url = $state('');
	let region = $state('');
	let pin = $state('');
	const tls = $derived(url.trim().startsWith('https://'));
	let diskGb = $state('100');
	let rate = $state('2000');
	let token = $state<string | null | undefined>(undefined);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	$effect(() => {
		if (!open) return;
		name = url = region = pin = '';
		diskGb = '100';
		rate = '2000';
		token = undefined;
		form.error = undefined;
		form.fields = {};
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		if (!NAME.test(name.trim())) errors.name = m.av2_shard_name_invalid();
		if (!shardUrlValid(url.trim())) errors.url = m.av2_shard_url_invalid();
		if (tls && pin.trim() && !PIN.test(pin.trim())) errors.tls_sha256 = m.av2_shard_pin_invalid();
		if (!(Number(diskGb) > 0)) errors.capacity_bytes = m.av2_number_invalid();
		if (!(Number(rate) >= 1)) errors.capacity_events_s = m.av2_number_invalid();
		if (!form.setFields(errors)) return;
		await form.run(
			async () => {
				const created = await registerShard({
					name: name.trim(),
					url: url.trim(),
					...(region.trim() ? { region: region.trim() } : {}),
					...(tls && pin.trim() ? { tls_sha256: pin.trim().toLowerCase() } : {}),
					capacity_bytes: Math.round(Number(diskGb) * 1e9),
					capacity_events_s: Math.round(Number(rate))
				});
				await queryClient.invalidateQueries({ queryKey: v2Keys.shards() });
				if (created.token) token = created.token;
				else open = false;
			},
			{
				// Nothing answered at the address (or not with TLS): the address is what to fix.
				onError: (error) => {
					if (error.problem !== 'connection_check_failed') return false;
					form.fields = { url: m.av2_shard_unreachable() };
					return true;
				}
			}
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		{#if token}
			<div class="grid gap-5">
				<Dialog.Header>
					<Dialog.Title>{m.av2_shard_token_title()}</Dialog.Title>
					<Dialog.Description>{m.av2_shard_token_note()}</Dialog.Description>
				</Dialog.Header>
				<SecretValue value={token} label={m.av2_shard_token()} />
				<Dialog.Footer>
					<Button onclick={() => (open = false)}>{m.action_done()}</Button>
				</Dialog.Footer>
			</div>
		{:else}
			<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
				<Dialog.Header>
					<Dialog.Title>{m.av2_shard_register()}</Dialog.Title>
				</Dialog.Header>
				<FormError message={form.error} />
				<Field id="shard-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={name}
							class="font-mono"
							placeholder="sgp-1"
							autocomplete="off"
							spellcheck={false}
							oninput={() => form.clear('name')}
						/>
					{/snippet}
				</Field>
				<Field id="shard-url" label={m.av2_shard_address()} error={form.fields.url}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={url}
							class="font-mono"
							placeholder="https://10.0.4.12:7300"
							autocomplete="off"
							spellcheck={false}
							oninput={() => form.clear('url')}
						/>
					{/snippet}
				</Field>
				{#if tls}
					<Field id="shard-pin" label={m.av2_shard_pin()} error={form.fields.tls_sha256}>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={pin}
								class="font-mono"
								placeholder={m.av2_shard_pin_auto()}
								autocomplete="off"
								spellcheck={false}
								oninput={() => form.clear('tls_sha256')}
							/>
						{/snippet}
					</Field>
				{/if}
				<Field id="shard-region" label={m.av2_shard_region()} error={form.fields.region}>
					{#snippet children(props)}
						<Input {...props} bind:value={region} maxlength={40} autocomplete="off" />
					{/snippet}
				</Field>
				<div class="grid grid-cols-2 gap-3">
					<Field id="shard-disk" label={m.av2_shard_disk_gb()} error={form.fields.capacity_bytes}>
						{#snippet children(props)}
							<Input {...props} bind:value={diskGb} inputmode="decimal" class="tabular-nums" />
						{/snippet}
					</Field>
					<Field id="shard-rate" label={m.av2_shard_rate()} error={form.fields.capacity_events_s}>
						{#snippet children(props)}
							<Input {...props} bind:value={rate} inputmode="numeric" class="tabular-nums" />
						{/snippet}
					</Field>
				</div>
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_working() : m.av2_shard_register()}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
