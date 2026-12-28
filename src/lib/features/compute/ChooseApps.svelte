<script lang="ts">
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Choice } from './choice.svelte.js';

	/** What of a repository runs: everything in its compose file, or which of its apps. */
	let { choice, class: className = '' }: { choice: Choice; class?: string } = $props();

	const uid = $props.id();
	/** What the file starts by itself. */
	const inFile = $derived(
		(choice.compose?.services ?? []).filter((one) => one.started).map((one) => one.name)
	);
	const ROW =
		'flex cursor-pointer items-center gap-3 border-t border-line py-2.5 first-of-type:border-t-0';
</script>

{#snippet apps()}
	{#each choice.apps as app (app.name)}
		<label class={ROW}>
			<Checkbox
				checked={choice.picked.includes(app.name)}
				onCheckedChange={(on) => choice.pick(app.name, on)}
			/>
			<span class="grid min-w-0 flex-1 leading-tight">
				<span class="flex items-center gap-2">
					<span class="truncate font-mono text-[13px] font-medium">{app.name}</span>
					<span class="text-[13px] text-gray-11">
						{app.kind === 'worker' ? m.compute_kind_worker() : app.framework}
					</span>
				</span>
				<span class="truncate font-mono text-[12.5px] text-gray-11">{app.root}</span>
			</span>
		</label>
	{/each}
{/snippet}

{#snippet everything(file: string)}
	<span class="grid min-w-0 flex-1 gap-0.5 leading-tight">
		<span class="text-sm wrap-anywhere">{m.choice_whole({ file })}</span>
		<span class="font-mono text-[12.5px] wrap-anywhere text-gray-11">{inFile.join(', ')}</span>
	</span>
{/snippet}

{#snippet one(whole: boolean)}
	<input
		type="radio"
		name="{uid}-whole"
		class="size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-input bg-card outline-none checked:border-5 checked:border-primary focus-visible:ring-3 focus-visible:ring-ring/50"
		checked={choice.whole === whole}
		onchange={() => (choice.whole = whole)}
	/>
{/snippet}

<div class={className}>
	<fieldset data-testid="choose-apps">
		<legend class="mb-1.5 text-sm font-medium">
			{choice.compose ? m.choice_what() : m.choice_title()}
		</legend>
		{#if !choice.compose}
			{@render apps()}
		{:else if choice.apps.length === 0}
			<p class="flex py-1">{@render everything(choice.compose.file)}</p>
		{:else}
			<label class={ROW}>{@render one(true)}{@render everything(choice.compose.file)}</label>
			<label class={ROW}>
				{@render one(false)}<span class="text-sm">{m.choice_some()}</span>
			</label>
			{#if !choice.whole}
				<div class="border-t border-line pl-7">{@render apps()}</div>
			{/if}
		{/if}
	</fieldset>
</div>
