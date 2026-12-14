<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import { POOLS, type Pool, type SystemWorkload } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { createWorkload, refreshFleet, updateWorkload } from './api';
	import {
		MAX_REPLICAS,
		emptyWorkloadForm,
		formFieldFor,
		formFromWorkload,
		specFromForm,
		type WorkloadForm
	} from './workload-form';

	/** Create (no `workload`) or edit a system workload. Input survives errors and reopening. */
	let {
		open = $bindable(false),
		workload = null,
		pool = 'system'
	}: { open?: boolean; workload?: SystemWorkload | null; pool?: Pool } = $props();

	const editing = $derived(workload !== null);
	let values = $state<WorkloadForm>(emptyWorkloadForm());
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	// Fill the form each time the sheet opens for a different workload (or for a new one).
	let filledFor = $state<string | null | undefined>(undefined);
	$effect(() => {
		if (!open) return;
		const id = workload?.id ?? null;
		if (filledFor === id) return;
		filledFor = id;
		values = workload ? formFromWorkload(workload) : emptyWorkloadForm(pool);
		form.fields = {};
		form.error = undefined;
	});

	const SANDBOXES = [
		{ value: 'runc', label: 'runc' },
		{ value: 'gvisor', label: 'gVisor' }
	] as const;

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = specFromForm(values, { checkName: !editing });
		if (!parsed.ok) {
			form.setFields(parsed.errors);
			return;
		}
		const done = await form.run(
			async () => {
				if (workload) {
					await updateWorkload(workload.id, { replicas: values.replicas, spec: parsed.spec });
					toast.success(m.workload_saved({ name: workload.name }));
				} else {
					const created = await createWorkload({
						name: values.name.trim(),
						pool: values.pool,
						replicas: values.replicas,
						spec: parsed.spec
					});
					toast.success(m.workload_created({ name: created.name }));
				}
				void refreshFleet();
			},
			{
				onError(error) {
					const fields: Record<string, string> = {};
					for (const [key, message] of Object.entries(error.fields)) {
						const field = formFieldFor(key);
						if (field) fields[field] = message;
					}
					if (error.code === 'name_taken') fields.name = error.message;
					if (Object.keys(fields).length === 0) return false;
					form.fields = fields;
					return true;
				}
			}
		);
		if (done) {
			filledFor = undefined;
			open = false;
			if (!workload) void queryClient.invalidateQueries({ queryKey: keys.overview });
		}
	}

	const clear = (field: keyof WorkloadForm) => () => form.clear(field);
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="w-full gap-0 sm:max-w-lg">
		<form bind:this={formEl} class="flex h-full flex-col" onsubmit={submit} novalidate>
			<Sheet.Header class="border-b px-5 py-4">
				<Sheet.Title class="text-base">
					{workload ? m.workload_edit_title({ name: workload.name }) : m.workload_create()}
				</Sheet.Title>
			</Sheet.Header>
			<div class="grid flex-1 content-start gap-5 overflow-y-auto px-5 py-4">
				<FormError message={form.error} calm={form.calm} />
				{#if !editing}
					<div class="grid gap-4 sm:grid-cols-[1fr_9rem]">
						<Field id="wl-name" label={m.field_name()} error={form.fields.name}>
							{#snippet children(props)}
								<Input
									{...props}
									bind:value={values.name}
									maxlength={40}
									autocomplete="off"
									spellcheck={false}
									class="font-mono"
									placeholder="ingress"
									oninput={clear('name')}
								/>
							{/snippet}
						</Field>
						<div class="grid gap-1.5">
							<span id="wl-pool-label" class="text-sm font-medium">{m.field_pool()}</span>
							<Select.Root
								type="single"
								value={values.pool}
								onValueChange={(value) => (values.pool = value as Pool)}
							>
								<Select.Trigger class="w-full" aria-labelledby="wl-pool-label">
									<span class="font-mono text-[13px]">{values.pool}</span>
								</Select.Trigger>
								<Select.Content>
									{#each POOLS as option (option)}
										<Select.Item value={option} label={option}>
											<span class="font-mono text-[13px]">{option}</span>
										</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						</div>
					</div>
				{/if}

				<Field id="wl-image" label={m.field_image()} error={form.fields.image}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={values.image}
							maxlength={512}
							autocomplete="off"
							spellcheck={false}
							class="font-mono"
							placeholder="ghcr.io/example/app:1.0"
							oninput={clear('image')}
						/>
					{/snippet}
				</Field>

				<div class="grid gap-4 sm:grid-cols-3">
					<Field id="wl-replicas" label={m.field_replicas()} error={form.fields.replicas}>
						{#snippet children(props)}
							<Input
								{...props}
								type="number"
								inputmode="numeric"
								min={0}
								max={MAX_REPLICAS}
								bind:value={values.replicas}
								oninput={clear('replicas')}
							/>
						{/snippet}
					</Field>
					<Field id="wl-cpu" label={m.workload_cpu_millis()} error={form.fields.cpuMillis}>
						{#snippet children(props)}
							<Input
								{...props}
								type="number"
								inputmode="numeric"
								min={10}
								step={10}
								bind:value={values.cpuMillis}
								oninput={clear('cpuMillis')}
							/>
						{/snippet}
					</Field>
					<Field id="wl-memory" label={m.workload_memory_mib()} error={form.fields.memoryMib}>
						{#snippet children(props)}
							<Input
								{...props}
								type="number"
								inputmode="numeric"
								min={8}
								step={8}
								bind:value={values.memoryMib}
								oninput={clear('memoryMib')}
							/>
						{/snippet}
					</Field>
				</div>

				<div class="grid gap-4 sm:grid-cols-2">
					<Field
						id="wl-command"
						label={m.field_command()}
						error={form.fields.command}
						hint={m.workload_one_per_line()}
					>
						{#snippet children(props)}
							<Textarea
								{...props}
								bind:value={values.command}
								rows={2}
								spellcheck={false}
								class="font-mono text-[13px]"
								oninput={clear('command')}
							/>
						{/snippet}
					</Field>
					<Field
						id="wl-args"
						label={m.field_args()}
						error={form.fields.args}
						hint={m.workload_one_per_line()}
					>
						{#snippet children(props)}
							<Textarea
								{...props}
								bind:value={values.args}
								rows={2}
								spellcheck={false}
								class="font-mono text-[13px]"
								oninput={clear('args')}
							/>
						{/snippet}
					</Field>
				</div>

				<Field
					id="wl-env"
					label={m.field_env()}
					error={form.fields.env}
					hint={m.workload_env_hint()}
				>
					{#snippet children(props)}
						<Textarea
							{...props}
							bind:value={values.env}
							rows={3}
							spellcheck={false}
							class="font-mono text-[13px]"
							placeholder="LOG_LEVEL=info"
							oninput={clear('env')}
						/>
					{/snippet}
				</Field>

				<Field
					id="wl-ports"
					label={m.field_ports()}
					error={form.fields.ports}
					hint={m.workload_ports_hint()}
				>
					{#snippet children(props)}
						<Textarea
							{...props}
							bind:value={values.ports}
							rows={2}
							spellcheck={false}
							class="font-mono text-[13px]"
							placeholder="http:8080"
							oninput={clear('ports')}
						/>
					{/snippet}
				</Field>

				<fieldset class="grid gap-2">
					<legend class="mb-2 text-sm font-medium">{m.workload_health()}</legend>
					<div class="grid gap-4 sm:grid-cols-[1fr_7rem]">
						<Field
							id="wl-health-path"
							label={m.workload_health_path_label()}
							error={form.fields.healthPath}
						>
							{#snippet children(props)}
								<Input
									{...props}
									bind:value={values.healthPath}
									maxlength={256}
									autocomplete="off"
									spellcheck={false}
									class="font-mono"
									placeholder="/healthz"
									oninput={clear('healthPath')}
								/>
							{/snippet}
						</Field>
						<Field id="wl-health-port" label={m.field_port()} error={form.fields.healthPort}>
							{#snippet children(props)}
								<Input
									{...props}
									bind:value={values.healthPort}
									inputmode="numeric"
									autocomplete="off"
									placeholder="8080"
									oninput={clear('healthPort')}
								/>
							{/snippet}
						</Field>
					</div>
				</fieldset>

				<div class="grid gap-1.5">
					<span id="wl-sandbox-label" class="text-sm font-medium">{m.field_sandbox()}</span>
					<Select.Root
						type="single"
						value={values.sandbox}
						onValueChange={(value) => (values.sandbox = value as WorkloadForm['sandbox'])}
					>
						<Select.Trigger class="w-full sm:w-48" aria-labelledby="wl-sandbox-label">
							{SANDBOXES.find((s) => s.value === values.sandbox)?.label}
						</Select.Trigger>
						<Select.Content>
							{#each SANDBOXES as option (option.value)}
								<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
			</div>
			<Sheet.Footer class="mt-auto flex-row justify-end gap-2 border-t px-5 py-3">
				<Sheet.Close>
					{#snippet child({ props })}
						<Button {...props} variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Sheet.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_saving() : workload ? m.action_save() : m.workload_create()}
				</Button>
			</Sheet.Footer>
		</form>
	</Sheet.Content>
</Sheet.Root>
