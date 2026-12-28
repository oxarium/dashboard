<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FieldError from '#lib/components/common/FieldError.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { idleDuration } from '#lib/features/compute/status.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { m } from '#lib/paraglide/messages.js';
	import { makeSandbox, sandboxKeys, type Sandbox } from './api';
	import { MIB, TIMES } from './words';

	/** A sandbox to look around in: an image, how long, how much memory, and whether it is online. */
	let {
		open = $bindable(false),
		environmentId,
		onmade
	}: { open?: boolean; environmentId: string; onmade: (sandbox: Sandbox) => void } = $props();

	const MEMORY = [256, 512, 1024, 2048, 4096, 8192];

	let image = $state('');
	/** MiB as text for the select; "" leaves it to the server, which knows what it has. */
	let memory = $state('');
	let time = $state(String(TIMES[1]));
	let internet = $state(true);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (open) return;
		[image, memory, time, internet] = ['', '', String(TIMES[1]), true];
		form.fields = {};
		form.error = undefined;
	});

	const memoryLabel = (value: string) =>
		value ? bytes(Number(value) * MIB) : m.sandbox_memory_auto();

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		await form.run(async () => {
			const sandbox = await makeSandbox(environmentId, {
				timeout_s: Number(time),
				internet,
				...(image.trim() ? { image: image.trim() } : {}),
				...(memory ? { memory_mb: Number(memory) } : {})
			});
			queryClient.setQueryData(sandboxKeys.one(sandbox.id), sandbox);
			void queryClient.invalidateQueries({ queryKey: sandboxKeys.living(environmentId) });
			open = false;
			onmade(sandbox);
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-sm">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{m.sandbox_new()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field
				id="sandbox-image"
				label={m.sandbox_image()}
				error={form.fields.image}
				hint={m.sandbox_image_hint()}
			>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={image}
						placeholder="python:3.14-slim"
						maxlength={512}
						autocomplete="off"
						autocapitalize="none"
						spellcheck={false}
						class="font-mono text-[13px]"
						oninput={() => form.clear('image')}
					/>
				{/snippet}
			</Field>
			<div class="grid grid-cols-2 items-start gap-4">
				<div class="grid gap-1.5">
					<Label id="sandbox-time">{m.sandbox_time()}</Label>
					<Select.Root type="single" bind:value={time}>
						<Select.Trigger class="w-full" aria-labelledby="sandbox-time">
							{idleDuration(Number(time))}
						</Select.Trigger>
						<Select.Content>
							{#each TIMES as seconds (seconds)}
								{@const label = idleDuration(seconds)}
								<Select.Item value={String(seconds)} {label}>{label}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				<div class="grid gap-1.5">
					<Label id="sandbox-memory">{m.sandbox_memory()}</Label>
					<Select.Root
						type="single"
						value={memory}
						onValueChange={(value) => {
							memory = value;
							form.clear('memory_mb');
						}}
					>
						<Select.Trigger
							class="w-full"
							aria-labelledby="sandbox-memory"
							aria-invalid={form.fields.memory_mb ? true : undefined}
							aria-describedby={form.fields.memory_mb ? 'sandbox-memory-error' : undefined}
						>
							{memoryLabel(memory)}
						</Select.Trigger>
						<Select.Content>
							{#each ['', ...MEMORY.map(String)] as value (value)}
								{@const label = memoryLabel(value)}
								<Select.Item {value} {label}>{label}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				{#if form.fields.memory_mb}
					<div class="col-span-2 -mt-2">
						<FieldError id="sandbox-memory-error" message={form.fields.memory_mb} />
					</div>
				{/if}
			</div>
			<div class="flex items-center gap-3">
				<span id="sandbox-internet" class="flex-1 text-sm font-medium">{m.sandbox_internet()}</span>
				<Switch
					checked={internet}
					labelledby="sandbox-internet"
					onchange={(on) => (internet = on)}
				/>
			</div>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : m.sandbox_make()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
