<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { openPort, type SandboxPort } from './api';

	/** An address for a web server that runs in the sandbox. Whoever has it can open it. */
	let { open = $bindable(false), sandboxId }: { open?: boolean; sandboxId: string } = $props();

	let port = $state('');
	let asLocalhost = $state(false);
	let given = $state<SandboxPort>();
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (open) return;
		given = undefined;
		form.fields = {};
		form.error = undefined;
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const number = Number(port.trim());
		const right = /^\d{1,5}$/.test(port.trim()) && number >= 1 && number <= 65_535;
		if (!form.setFields(right ? {} : { port: m.definitions_port_invalid() })) return;
		await form.run(async () => {
			given = await openPort(sandboxId, number, asLocalhost);
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{m.sandbox_port_open()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field id="sandbox-port" label={m.sandbox_port()} error={form.fields.port}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={port}
						placeholder="5173"
						inputmode="numeric"
						maxlength={5}
						autocomplete="off"
						class="w-28 tabular-nums"
						oninput={() => {
							form.clear('port');
							given = undefined;
						}}
					/>
				{/snippet}
			</Field>
			<div class="grid gap-0.5">
				<label class="flex items-center gap-2.5 text-sm">
					<Checkbox bind:checked={asLocalhost} onCheckedChange={() => (given = undefined)} />
					{m.sandbox_port_localhost()}
				</label>
				<p class="pl-6.5 text-[13px] text-gray-11">{m.sandbox_port_localhost_hint()}</p>
			</div>
			{#if given}
				<div class="grid gap-1.5">
					<SecretValue value={given.url} label={m.sandbox_port_address()} />
					<p class="text-[13px] text-gray-11">{m.sandbox_port_key()}</p>
				</div>
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_close()}</Button>
					{/snippet}
				</Dialog.Close>
				{#if given}
					<Button href={given.url} target="_blank" rel="noopener noreferrer">
						{m.sandbox_port_visit()}
					</Button>
				{:else}
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_working() : m.sandbox_port_get()}
					</Button>
				{/if}
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
