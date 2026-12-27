<script lang="ts" module>
	export type VariableDraft = {
		key: string;
		/** Empty while editing: the value stays as it is. */
		value: string;
		editing: boolean;
		/** Whether builds see it, once somebody has said so: until then its name decides. */
		build?: boolean | undefined;
		/** What it was when the editor opened. */
		built?: boolean | undefined;
		/** What the repository's example has for it. */
		example?: string | undefined;
	};
</script>

<script lang="ts">
	import type { EnvironmentKind } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { tick } from 'svelte';
	import { isPublicKey, normalizeKey, VARIABLE_KEY, VARIABLE_VALUE_MAX } from './api';

	/**
	 * Write-only editor. The value is typed here, sent once, then dropped from memory.
	 * Existing values are never fetched or shown.
	 */
	let {
		open = $bindable(false),
		draft = $bindable(),
		existingKeys,
		managedKeys = new Set<string>(),
		environmentName,
		environmentKind,
		builds = false,
		error,
		fieldErrors = {},
		onsubmit
	}: {
		open?: boolean;
		draft: VariableDraft;
		existingKeys: ReadonlySet<string>;
		/** Keys the platform writes (database URLs): never set by hand. */
		managedKeys?: ReadonlySet<string>;
		environmentName: string;
		environmentKind: EnvironmentKind;
		/** This server builds, so a variable can be there for a build too. */
		builds?: boolean;
		error?: string | undefined;
		fieldErrors?: Record<string, string>;
		onsubmit: (draft: VariableDraft) => void;
	} = $props();

	let keyEl = $state<HTMLInputElement | null>(null);
	let valueEl = $state<HTMLTextAreaElement | null>(null);
	let touched = $state(false);

	const keyInvalid = $derived(draft.key.length > 0 && !VARIABLE_KEY.test(draft.key));
	const keyManaged = $derived(managedKeys.has(draft.key));
	const replaces = $derived(!draft.editing && existingKeys.has(draft.key));
	const keyError = $derived(
		fieldErrors.key ??
			(keyInvalid
				? m.variables_key_invalid()
				: keyManaged
					? m.variables_key_managed()
					: touched && !draft.key
						? m.field_required()
						: undefined)
	);
	/** Nothing was changed yet: an empty field must not empty a value that is in use. */
	const same = $derived(draft.editing && !draft.value && draft.build === draft.built);
	const valueError = $derived(
		fieldErrors.value ??
			(draft.value.length > VARIABLE_VALUE_MAX
				? m.field_too_long()
				: touched && same
					? m.field_required()
					: undefined)
	);

	function submit(event: SubmitEvent) {
		event.preventDefault();
		touched = true;
		if (!draft.key || keyInvalid || keyManaged) {
			keyEl?.focus();
			return;
		}
		if (valueError) {
			valueEl?.focus();
			return;
		}
		onsubmit(draft);
	}

	$effect(() => {
		if (!open) touched = false;
	});
</script>

<Sheet.Root bind:open>
	<Sheet.Content
		side="right"
		class="w-full gap-0 sm:max-w-md"
		onOpenAutoFocus={async (event) => {
			event.preventDefault();
			await tick();
			(draft.editing ? valueEl : keyEl)?.focus();
		}}
	>
		<form class="flex h-full flex-col" onsubmit={submit} novalidate autocomplete="off">
			<Sheet.Header class="border-b px-5 py-4">
				<Sheet.Title class="text-base">
					{#if draft.editing}
						{m.variables_edit_title()} <span class="font-mono text-[14px]">{draft.key}</span>
					{:else}
						{m.variables_add()}
					{/if}
				</Sheet.Title>
				<Sheet.Description class="font-mono text-[12.5px]">{environmentName}</Sheet.Description>
			</Sheet.Header>
			<div class="grid flex-1 content-start gap-4 overflow-y-auto px-5 py-4">
				{#if environmentKind === 'production'}
					<p class="notice">
						{m.variables_production_notice()}
					</p>
				{/if}
				<FormError message={error} />
				{#if !draft.editing}
					<Field
						id="variable-key"
						label={m.field_key()}
						error={keyError}
						hint={replaces ? m.variables_replaces_hint() : undefined}
					>
						{#snippet children(props)}
							<Input
								{...props}
								bind:ref={keyEl}
								value={draft.key}
								oninput={(event) => {
									const input = event.currentTarget;
									const position = input.selectionStart;
									draft.key = normalizeKey(input.value);
									input.value = draft.key;
									if (position !== null) input.setSelectionRange(position, position);
								}}
								maxlength={128}
								placeholder="DATABASE_URL"
								autocomplete="off"
								autocapitalize="characters"
								spellcheck={false}
								class="font-mono"
							/>
						{/snippet}
					</Field>
				{/if}
				<Field id="variable-value" label={m.field_value()} error={valueError}>
					{#snippet children(props)}
						<Textarea
							{...props}
							bind:ref={valueEl}
							bind:value={draft.value}
							rows={6}
							autocomplete="off"
							autocapitalize="off"
							spellcheck={false}
							data-1p-ignore
							data-lpignore="true"
							placeholder={draft.example ||
								(draft.editing && builds ? m.variables_value_kept() : undefined)}
							class="min-h-32 font-mono text-[13px] break-all"
						/>
					{/snippet}
				</Field>
				{#if builds}
					<label class="flex w-fit cursor-pointer items-center gap-2.5 text-sm">
						<Checkbox
							checked={draft.build ?? isPublicKey(draft.key)}
							onCheckedChange={(next) => (draft.build = next)}
						/>
						{m.variables_for_builds()}
					</label>
				{/if}
			</div>
			<Sheet.Footer class="flex-row justify-end gap-2 border-t px-5 py-3">
				<Sheet.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Sheet.Close>
				<Button type="submit">{m.action_save()}</Button>
			</Sheet.Footer>
		</form>
	</Sheet.Content>
</Sheet.Root>
