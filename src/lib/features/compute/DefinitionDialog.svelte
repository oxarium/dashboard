<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import {
		definitionConfig,
		definitionFields,
		definitionValues,
		validateDefinition,
		type DefinitionError,
		type DefinitionValues
	} from './definition-form';
	import {
		BUILDERS,
		createDefinition,
		definitionKeys,
		KINDS,
		updateDefinition,
		type DefinitionKind,
		type ServiceBuilder,
		type ServiceDefinition
	} from './definitions-api';

	/** Add a service definition, or change one. Name and kind are fixed once it exists. */
	let {
		open = $bindable(false),
		projectId,
		editing
	}: { open?: boolean; projectId: string; editing: ServiceDefinition | null } = $props();

	let values = $state<DefinitionValues>(definitionValues());
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const shown = $derived(definitionFields(values));
	/** Keys the last deployment's oxarium.toml set: shown, not editable. */
	const fromFile = $derived(new Set(editing?.config_keys_from_file ?? []));

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			values = definitionValues(editing ?? undefined);
			form.fields = {};
			form.error = undefined;
		}
		wasOpen = open;
	});

	const KIND: Record<DefinitionKind, () => string> = {
		web: m.compute_kind_web,
		api: m.compute_kind_api,
		worker: m.compute_kind_worker,
		cron: m.compute_kind_cron
	};
	const KIND_HINT: Record<DefinitionKind, () => string> = {
		web: m.definitions_kind_hint_web,
		api: m.definitions_kind_hint_api,
		worker: m.definitions_kind_hint_worker,
		cron: m.definitions_kind_hint_cron
	};
	const COPY: Record<DefinitionError, () => string> = {
		required: m.field_required,
		name_invalid: m.definitions_name_invalid,
		port_invalid: m.definitions_port_invalid,
		schedule_invalid: m.definitions_schedule_invalid
	};
	const builderLabel = (builder: ServiceBuilder) =>
		builder === 'auto' ? m.definitions_builder_auto() : builder;
	/** The API names config fields `config.<key>`; the form's own are bare. */
	const errorOf = (key: keyof DefinitionValues) => form.fields[key] ?? form.fields[`config.${key}`];
	const hintOf = (key: string, hint?: string) =>
		fromFile.has(key) ? m.definitions_from_file() : hint;
	function clear(key: keyof DefinitionValues) {
		form.clear(key);
		form.clear(`config.${key}`);
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const errors = validateDefinition(values, !editing);
		const shownErrors = Object.fromEntries(
			Object.entries(errors).map(([key, code]) => [key, COPY[code]()])
		);
		if (!form.setFields(shownErrors)) return;
		await form.run(async () => {
			const root = values.root.trim() || '.';
			const saved = editing
				? await updateDefinition(editing.id, {
						root,
						config: definitionConfig(values, editing.config_keys_from_file)
					})
				: await createDefinition(projectId, {
						name: values.name,
						kind: values.kind,
						root,
						config: definitionConfig(values)
					});
			await queryClient.invalidateQueries({ queryKey: definitionKeys.list(projectId) });
			toast.success(
				editing
					? m.definitions_saved({ name: saved.name })
					: m.definitions_created({ name: saved.name })
			);
			open = false;
		});
	}
</script>

{#snippet text(
	key: 'dockerfile' | 'build' | 'start' | 'output' | 'schedule' | 'root',
	label: string,
	maxlength: number,
	hint: string | undefined,
	placeholder: string
)}
	<Field id="definition-{key}" {label} hint={hintOf(key, hint)} error={errorOf(key)}>
		{#snippet children(props)}
			<Input
				{...props}
				bind:value={values[key]}
				{maxlength}
				{placeholder}
				readonly={fromFile.has(key)}
				autocomplete="off"
				autocapitalize="none"
				spellcheck={false}
				class="font-mono text-[13px]"
				oninput={() => clear(key)}
			/>
		{/snippet}
	</Field>
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>
					{editing ? m.definitions_edit_title({ name: editing.name }) : m.definitions_add_title()}
				</Dialog.Title>
				<Dialog.Description>{m.definitions_next_deploy()}</Dialog.Description>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#if !editing}
				<div class="grid gap-4 sm:grid-cols-2">
					<Field id="definition-name" label={m.field_name()} error={errorOf('name')}>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={values.name}
								maxlength={20}
								placeholder="web"
								autocomplete="off"
								autocapitalize="none"
								spellcheck={false}
								class="font-mono text-[13px]"
								oninput={() => clear('name')}
							/>
						{/snippet}
					</Field>
					<div class="grid content-start gap-1.5">
						<Label id="definition-kind-label">{m.definitions_kind()}</Label>
						<Select.Root
							type="single"
							value={values.kind}
							onValueChange={(value) => (values.kind = value as DefinitionKind)}
						>
							<Select.Trigger
								class="w-full"
								aria-labelledby="definition-kind-label"
								aria-describedby="definition-kind-hint"
							>
								{KIND[values.kind]()}
							</Select.Trigger>
							<Select.Content>
								{#each KINDS as option (option)}
									<Select.Item value={option} label={KIND[option]()}>{KIND[option]()}</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</div>
				<p id="definition-kind-hint" class="-mt-3 text-sm text-gray-11">
					{KIND_HINT[values.kind]()}
				</p>
			{/if}
			<div class="grid gap-4 sm:grid-cols-2">
				{@render text('root', m.definitions_root(), 256, m.definitions_root_hint(), '.')}
				<div class="grid content-start gap-1.5">
					<Label id="definition-builder-label">{m.definitions_builder()}</Label>
					<Select.Root
						type="single"
						value={values.builder}
						disabled={fromFile.has('builder')}
						onValueChange={(value) => (values.builder = value as ServiceBuilder)}
					>
						<Select.Trigger
							class="w-full"
							aria-labelledby="definition-builder-label"
							aria-describedby={fromFile.has('builder') ? 'definition-builder-hint' : undefined}
						>
							{builderLabel(values.builder)}
						</Select.Trigger>
						<Select.Content>
							{#each BUILDERS as option (option)}
								<Select.Item value={option} label={builderLabel(option)}>
									{builderLabel(option)}
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
					{#if fromFile.has('builder')}
						<p id="definition-builder-hint" class="text-sm text-gray-11">
							{m.definitions_from_file()}
						</p>
					{/if}
				</div>
			</div>
			{#if shown.dockerfile}
				{@render text('dockerfile', m.definitions_dockerfile(), 256, undefined, 'Dockerfile')}
			{/if}
			{#if shown.build}
				{@render text(
					'build',
					m.definitions_build(),
					2048,
					m.definitions_optional(),
					'npm run build'
				)}
			{/if}
			{#if shown.start}
				{@render text('start', m.definitions_start(), 2048, m.definitions_optional(), 'npm start')}
			{/if}
			{#if shown.output}
				{@render text('output', m.definitions_output(), 256, m.definitions_optional(), 'dist')}
			{/if}
			{#if shown.schedule}
				{@render text(
					'schedule',
					m.definitions_schedule(),
					100,
					m.definitions_schedule_hint(),
					'0 18 * * *'
				)}
			{/if}
			{#if shown.port}
				<Field
					id="definition-port"
					label={m.definitions_port()}
					hint={hintOf('port')}
					error={errorOf('port')}
					class="max-w-32"
				>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={values.port}
							placeholder={m.definitions_port_auto()}
							inputmode="numeric"
							maxlength={5}
							readonly={fromFile.has('port')}
							autocomplete="off"
							class="font-mono text-[13px]"
							oninput={() => clear('port')}
						/>
					{/snippet}
				</Field>
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_saving() : m.action_save()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
