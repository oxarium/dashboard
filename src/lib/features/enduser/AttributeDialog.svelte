<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import {
		ATTRIBUTE_NAME,
		ATTRIBUTE_TYPES,
		authKeys,
		createAttribute,
		updateAttribute,
		type Attribute,
		type AttributeType
	} from './api';
	import { ATTRIBUTE_TYPE, SCOPE, valueProblemText, WRITABLE } from './labels';
	import ValueInput from './ValueInput.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { parseOptions, parseValue, rulesFor, valueText } from './values';
	import { writersText } from './writers';
	import { projectNamesQuery } from '#lib/features/projects/api.js';
	import { createQuery } from '@tanstack/svelte-query';

	/** Defines an attribute, or with `editing` changes what may change (never name, type or scope). */
	let {
		open = $bindable(false),
		projectId,
		editing,
		keepsWriters = false
	}: {
		open?: boolean;
		projectId: string;
		editing?: Attribute | undefined;
		/** The control plane keeps a shared attribute's writers (an older one has no such list). */
		keepsWriters?: boolean;
	} = $props();

	const shell = useShell();
	// A workspace attribute is seen by every project: only an admin defines one.
	const scopes = $derived(
		shell.can('admin') || editing ? (['project', 'workspace'] as const) : (['project'] as const)
	);

	let name = $state('');
	let type = $state<AttributeType>('string');
	let scope = $state<Attribute['scope']>('project');
	let writableBy = $state<Attribute['writable_by']>('backend');
	let inSession = $state(false);
	let writers = $state<string[]>([]);
	// Limits, as typed; which ones show depends on the type.
	let options = $state('');
	let min = $state('');
	let max = $state('');
	let maxLength = $state('');
	let pattern = $state('');
	let initial = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	// Each opening starts from the attribute being edited, or from nothing.
	$effect(() => {
		if (!open) return;
		const rules = editing?.validation ?? {};
		name = editing?.name ?? '';
		type = editing?.type ?? 'string';
		scope = editing?.scope ?? 'project';
		writableBy = editing?.writable_by ?? 'backend';
		inSession = editing?.include_in_session ?? false;
		writers = [...(editing?.writers ?? [])];
		options = (rules.options ?? []).join(', ');
		min = rules.min === undefined ? '' : String(rules.min);
		max = rules.max === undefined ? '' : String(rules.max);
		maxLength = rules.max_length === undefined ? '' : String(rules.max_length);
		pattern = rules.pattern ?? '';
		initial = valueText(editing?.default);
		form.error = undefined;
		form.fields = {};
	});

	// Who writes a shared attribute: projects of the workspace, chosen by name.
	const withWriters = $derived(
		scope === 'workspace' && keepsWriters && (!editing || Array.isArray(editing.writers))
	);
	const projectNames = createQuery(() => ({
		...projectNamesQuery(shell.workspace?.id ?? ''),
		enabled: open && withWriters && Boolean(shell.workspace)
	}));
	const projects = $derived(
		[...(projectNames.data ?? new Map<string, string>())]
			.map(([id, label]) => ({ id, label }))
			.sort((a, b) => a.label.localeCompare(b.label))
	);
	const writersShown = $derived(
		writers.length === 0
			? m.enduser_attr_writers_none()
			: (writersText({ scope: 'workspace', writers }, projectNames.data ?? new Map())?.shown ?? '')
	);

	// The default's own control follows the limits as they are typed (the choices of a choice).
	const draft = $derived({ type, validation: { options: parseOptions(options) } });
	function setType(next: AttributeType) {
		type = next;
		initial = '';
		form.clear('default');
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const value = name.trim();
		const errors: Record<string, string> = {};
		if (!value) errors.name = m.field_required();
		else if (!ATTRIBUTE_NAME.test(value)) errors.name = m.enduser_attr_name_invalid();
		const limits = rulesFor(type, { options, min, max, maxLength, pattern });
		if (!limits.ok) {
			errors[limits.field] = {
				options: m.enduser_attr_options_required,
				min: m.enduser_value_number,
				max: limits.problem === 'min' ? m.enduser_attr_max_below_min : m.enduser_value_number,
				max_length: m.enduser_attr_max_length_invalid,
				pattern: m.enduser_attr_pattern_invalid
			}[limits.field as 'options' | 'min' | 'max' | 'max_length' | 'pattern']();
		}
		const validation = limits.ok ? limits.rules : {};
		const start = parseValue({ type, validation }, initial);
		if (limits.ok && !start.ok) errors.default = valueProblemText(start.problem, validation);
		if (!form.setFields(errors) || !start.ok) return;
		await form.run(
			async () => {
				const change = {
					writable_by: writableBy,
					include_in_session: inSession,
					default: start.value,
					validation,
					// A new one sends the list only when something is chosen (an older control plane
					// knows no such field); a change replaces it.
					...(withWriters && (editing || writers.length > 0) ? { writers } : {})
				};
				const saved = editing
					? await updateAttribute(editing.id, change)
					: await createAttribute(
							{ workspaceId: shell.workspace?.id ?? '', projectId },
							{ name: value, type, scope, ...change }
						);
				// Defaults and limits show on the users' pages too.
				void queryClient.invalidateQueries({ queryKey: authKeys.all(projectId) });
				toast.success(
					editing
						? m.enduser_attr_saved({ name: saved.name })
						: m.enduser_attr_added({ name: saved.name })
				);
				open = false;
			},
			{
				onError: (error) => {
					if (error.code !== 'name_taken') return false;
					form.setFields({ name: m.enduser_attr_name_taken() });
					return true;
				}
			}
		);
	}
</script>

{#snippet choice<T extends string>(
	id: string,
	label: string,
	value: T,
	options: readonly T[],
	labels: Record<T, () => string>,
	set: (value: T) => void,
	disabled = false
)}
	<div class="grid gap-1.5">
		<Label id="{id}-label">{label}</Label>
		<Select.Root type="single" {value} {disabled} onValueChange={(next) => set(next as T)}>
			<Select.Trigger class="w-full" aria-labelledby="{id}-label">
				{labels[value]()}
			</Select.Trigger>
			<Select.Content>
				{#each options as option (option)}
					<Select.Item value={option} label={labels[option]()}>{labels[option]()}</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
	</div>
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{editing ? m.enduser_attr_edit() : m.enduser_attr_add()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
				<Field id="attribute-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={name}
							placeholder="plan"
							disabled={Boolean(editing)}
							maxlength={40}
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							class="font-mono text-[13px]"
							oninput={() => form.clear('name')}
						/>
					{/snippet}
				</Field>
				{@render choice(
					'attribute-type',
					m.field_type(),
					type,
					ATTRIBUTE_TYPES,
					ATTRIBUTE_TYPE,
					setType,
					Boolean(editing)
				)}
			</div>
			{#if type === 'enum'}
				<Field id="attribute-options" label={m.enduser_attr_options()} error={form.fields.options}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={options}
							placeholder="free, pro, team"
							maxlength={1000}
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							oninput={() => form.clear('options')}
						/>
					{/snippet}
				</Field>
			{:else if type === 'number'}
				<div class="grid grid-cols-2 gap-4">
					<Field id="attribute-min" label={m.enduser_attr_min()} error={form.fields.min}>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={min}
								inputmode="decimal"
								maxlength={20}
								autocomplete="off"
								class="tabular-nums"
								oninput={() => form.clear('min')}
							/>
						{/snippet}
					</Field>
					<Field id="attribute-max" label={m.enduser_attr_max()} error={form.fields.max}>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={max}
								inputmode="decimal"
								maxlength={20}
								autocomplete="off"
								class="tabular-nums"
								oninput={() => form.clear('max')}
							/>
						{/snippet}
					</Field>
				</div>
			{:else if type === 'string'}
				<div class="grid gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
					<Field
						id="attribute-max-length"
						label={m.enduser_attr_max_length()}
						error={form.fields.max_length}
					>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={maxLength}
								inputmode="numeric"
								maxlength={5}
								autocomplete="off"
								class="tabular-nums"
								oninput={() => form.clear('max_length')}
							/>
						{/snippet}
					</Field>
					<Field
						id="attribute-pattern"
						label={m.enduser_attr_pattern()}
						error={form.fields.pattern}
					>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={pattern}
								placeholder="[a-z0-9-]+"
								maxlength={200}
								autocomplete="off"
								autocapitalize="none"
								spellcheck={false}
								class="font-mono text-[13px]"
								oninput={() => form.clear('pattern')}
							/>
						{/snippet}
					</Field>
				</div>
			{/if}
			<Field id="attribute-default" label={m.enduser_attr_default()} error={form.fields.default}>
				{#snippet children(props)}
					<ValueInput
						{...props}
						attribute={draft}
						bind:value={initial}
						onchange={() => form.clear('default')}
					/>
				{/snippet}
			</Field>
			<div class="grid gap-4 sm:grid-cols-2">
				{@render choice(
					'attribute-scope',
					m.enduser_attr_scope(),
					scope,
					scopes,
					SCOPE,
					(value) => (scope = value),
					Boolean(editing) || scopes.length === 1
				)}
				{@render choice(
					'attribute-writable',
					m.enduser_attr_writable(),
					writableBy,
					['backend', 'user'] as const,
					WRITABLE,
					(value) => (writableBy = value)
				)}
			</div>
			{#if withWriters}
				<Field
					id="attribute-writers"
					label={m.enduser_attr_writers()}
					error={form.fields.writers}
					hint={m.enduser_attr_writers_note()}
				>
					{#snippet children(props)}
						<Select.Root
							type="multiple"
							value={writers}
							onValueChange={(next) => {
								writers = next;
								form.clear('writers');
							}}
						>
							<Select.Trigger
								class="w-full"
								id={props.id}
								aria-describedby={props['aria-describedby']}
								aria-invalid={props['aria-invalid']}
								data-testid="attribute-writers-select"
							>
								<span class="truncate {writers.length === 0 ? 'text-gray-11' : ''}">
									{writersShown}
								</span>
							</Select.Trigger>
							<Select.Content>
								{#each projects as project (project.id)}
									<Select.Item value={project.id} label={project.label}>
										{project.label}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					{/snippet}
				</Field>
			{/if}
			<div class="flex items-center gap-3 border-y border-line py-3">
				<div class="grid flex-1 gap-0.5">
					<span id="attribute-session" class="text-sm font-medium">
						{m.enduser_attr_session()}
					</span>
					<span id="attribute-session-hint" class="text-[13px] text-gray-11">
						{m.enduser_attr_session_hint()}
					</span>
				</div>
				<Switch
					checked={inSession}
					labelledby="attribute-session"
					describedby="attribute-session-hint"
					onchange={(next) => (inSession = next)}
				/>
			</div>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : editing ? m.action_save() : m.enduser_attr_add()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
