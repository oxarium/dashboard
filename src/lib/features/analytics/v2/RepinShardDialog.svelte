<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { PIN, repinShard, v2Keys, type AnalyticsShard } from './api';

	/**
	 * "The certificate changed" (a rebuilt disk): pins it again, the given one or the one the shard
	 * shows now. The old pin stays on screen beside the new one, so the operator can check both.
	 */
	let { open = $bindable(false), shard }: { open?: boolean; shard: AnalyticsShard | null } =
		$props();

	let pin = $state('');
	let before = $state('');
	let after = $state<string | null>(null);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	$effect(() => {
		if (!open) return;
		pin = '';
		after = null;
		before = shard?.tls_sha256 ?? '';
		form.error = undefined;
		form.fields = {};
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!shard) return;
		const id = shard.id;
		const invalid = pin.trim() !== '' && !PIN.test(pin.trim());
		if (!form.setFields(invalid ? { tls_sha256: m.av2_shard_pin_invalid() } : {})) return;
		await form.run(
			async () => {
				const pinned = await repinShard(id, pin.trim().toLowerCase() || undefined);
				await queryClient.invalidateQueries({ queryKey: v2Keys.shards() });
				after = pinned.tls_sha256 ?? '';
			},
			{
				onError: (error) => {
					if (error.problem !== 'connection_check_failed') return false;
					form.error = m.av2_shard_unreachable();
					return true;
				}
			}
		);
	}
</script>

{#snippet pinRow(label: string, value: string, testid: string)}
	<div class="grid gap-1">
		<dt class="text-[13px] text-gray-11">{label}</dt>
		<dd class="font-mono text-[12.5px] break-all" data-testid={testid}>{value || '–'}</dd>
	</div>
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		{#if after !== null}
			<div class="grid gap-5">
				<Dialog.Header>
					<Dialog.Title>{m.av2_shard_repinned({ name: shard?.name ?? '' })}</Dialog.Title>
				</Dialog.Header>
				<dl class="grid gap-3">
					{@render pinRow(m.av2_shard_pin_before(), before, 'pin-before')}
					{@render pinRow(m.av2_shard_pin_now(), after, 'pin-after')}
				</dl>
				<Dialog.Footer>
					<Button onclick={() => (open = false)}>{m.action_done()}</Button>
				</Dialog.Footer>
			</div>
		{:else}
			<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
				<Dialog.Header>
					<Dialog.Title>{m.av2_shard_repin_title({ name: shard?.name ?? '' })}</Dialog.Title>
				</Dialog.Header>
				<FormError message={form.error} />
				<dl class="grid gap-3">
					{@render pinRow(m.av2_shard_pin_now(), before, 'pin-before')}
				</dl>
				<Field id="shard-repin" label={m.av2_shard_pin_new()} error={form.fields.tls_sha256}>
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
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_working() : m.av2_shard_repin()}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
