<script lang="ts">
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Missing } from './missing.svelte.js';

	/** Where a deployment says that it failed: the variables that it may have failed for, to put right. */
	let {
		missing,
		class: className = ''
	}: {
		missing: Missing;
		/** Of the box around each group: a border of the group itself would run through its name. */
		class?: string;
	} = $props();

	const uid = $props.id();
</script>

{#if missing.unseen.length > 0}
	<div class={className}>
		<fieldset class="grid gap-2.5" data-testid="missing-unseen">
			<legend class="mb-2.5 text-sm font-medium">{m.missing_unseen()}</legend>
			{#each missing.unseen as key (key)}
				<label class="flex w-fit cursor-pointer items-center gap-2.5 font-mono text-[13px]">
					<Checkbox
						checked={!missing.kept.has(key)}
						onCheckedChange={(on) => (on ? missing.kept.delete(key) : missing.kept.add(key))}
					/>
					<span class="wrap-anywhere">{key}</span>
				</label>
			{/each}
		</fieldset>
	</div>
{/if}
{#if missing.unset.length > 0}
	<div class={['@container', className]}>
		<fieldset class="grid gap-2" data-testid="missing-unset">
			<legend class="mb-2.5 text-sm font-medium">{m.missing_unset()}</legend>
			{#each missing.unset as { key, example } (key)}
				<div
					class="grid items-center gap-x-4 gap-y-1 @lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]"
				>
					<label for="{uid}-{key}" class="truncate font-mono text-[13px]">{key}</label>
					<Input
						id="{uid}-{key}"
						value={missing.typed.get(key) ?? ''}
						oninput={(event) => missing.typed.set(key, event.currentTarget.value)}
						placeholder={example}
						autocomplete="off"
						autocapitalize="none"
						spellcheck={false}
						data-1p-ignore
						data-lpignore="true"
						class="h-8 font-mono text-[13px]"
					/>
				</div>
			{/each}
		</fieldset>
	</div>
{/if}
