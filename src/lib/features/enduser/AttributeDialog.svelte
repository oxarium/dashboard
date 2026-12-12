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
		type Attribute,
		type AttributeType
	} from './api';
	import { ATTRIBUTE_TYPE, SCOPE, valueProblemText, WRITABLE } from './labels';
	import ValueInput from './ValueInput.svelte';
	import { parseOptions, parseValue, rulesFor } from './values';

	let { open = $bindable(false), projectId }: { open?: boolean; projectId: string } = $props();

	let name = $state('');
	let type = $state<AttributeType>('string');
	let scope = $state<Attribute['scope']>('project');
	let writableBy = $state<Attribute['writable_by']>('backend');
	let inSession = $state(false);
	// Limits, as typed; which ones show depends on the type.
	let options = $state('');
	let min = $state('');
	let max = $state('');
	let maxLength = $state('');
	let pattern = $state('');
	let initial = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (open) return;
		name = '';
		type = 'string';
		scope = 'project';
		writableBy = 'backend';
		inSession = false;
		options = min = max = maxLength = pattern = initial = '';
	});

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
				const created = await createAttribute(projectId, {
					name: value,
					type,
					scope,
					writable_by: writableBy,
					include_in_session: inSession,
					default: start.value,
					validation
				});
				void queryClient.invalidateQueries({ queryKey: authKeys.attributes(projectId) });
				toast.success(m.enduser_attr_added({ name: created.name }));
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
	set: (value: T) => void
)}
	<div class="grid gap-1.5">
		<Label id="{id}-label">{label}</Label>
		<Select.Root type="single" {value} onValueChange={(next) => set(next as T)}>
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
				<Dialog.Title>{m.enduser_attr_add()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} />
			<div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
				<Field id="attribute-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={name}
							placeholder="plan"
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
					setType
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
					['project', 'workspace'] as const,
					SCOPE,
					(value) => (scope = value)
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
			<div class="flex items-center gap-3 rounded-xl well px-3.5 py-3">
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
					{form.pending ? m.state_working() : m.enduser_attr_add()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
