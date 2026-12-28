<script lang="ts">
	import FormError from '#lib/components/common/FormError.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import AppAnswers from './AppAnswers.svelte';
	import Findings from './Findings.svelte';
	import ReleaseCommands from './ReleaseCommands.svelte';
	import WebPage from './WebPage.svelte';
	import type { RepositoryFile } from './repository-file.svelte.js';

	/**
	 * What a compose file of the repository asks before it runs, and what stands in its way. The
	 * button that sends the answers is the one of whatever shows this.
	 */
	let {
		file,
		fresh = false,
		onsubmit,
		class: className = ''
	}: {
		file: RepositoryFile;
		/** Nothing of it runs yet: whose Postgres it gets can still be chosen. */
		fresh?: boolean;
		/** Enter in one of its fields. */
		onsubmit: () => void;
		/** Of the box around each group. */
		class?: string;
	} = $props();

	const { check, form } = $derived(file);
	const errors = $derived(check.errors);
	const notes = $derived(check.notes);
	const asks = $derived(
		check.asks || (fresh && (check.answer?.databases ?? []).some((one) => one.shared))
	);
</script>

{#snippet page()}<WebPage {check} {form} />{/snippet}
{#snippet inSight()}
	{#if check.unclear}{@render page()}{/if}
	<ReleaseCommands {check} />
{/snippet}

<form
	bind:this={file.element}
	onsubmit={(event) => {
		event.preventDefault();
		onsubmit();
	}}
	novalidate
	class="contents"
	data-testid="file-questions"
>
	{#if file.loading}
		<div class={className} aria-busy="true">
			<div class="grid max-w-lg gap-2"><Skeleton class="h-4 w-32" /><Skeleton class="h-9" /></div>
		</div>
	{/if}
	{#if errors.length > 0}
		<section class={className} aria-live="polite">
			<h3 class="mb-1 text-sm font-medium">{m.apps_fix_first()}</h3>
			<div class="in-data-card:-mx-5"><Findings findings={errors} tone="error" /></div>
		</section>
	{/if}
	{#if asks}
		<div class={className}>
			<div class="max-w-lg">
				<AppAnswers
					name=""
					bind:values={check.values}
					bind:managed={check.managed}
					questions={check.answer?.questions ?? []}
					check={check.answer}
					named={false}
					{fresh}
					own
					{form}
					children={check.unclear || check.commands.length > 0 ? inSight : undefined}
					extra={!check.unclear && check.offered.length > 0 ? page : undefined}
				/>
			</div>
		</div>
	{:else if form.error}
		<div class={className}><FormError message={form.error} calm={form.calm} /></div>
	{/if}
	{#if notes.length > 0}
		<details class={className}>
			<summary
				class="w-fit cursor-pointer rounded-sm text-[13px] text-gray-11 outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
			>
				{m.apps_differs()} ({formatNumber(notes.length)})
			</summary>
			<div class="mt-2 in-data-card:-mx-5">
				<Findings findings={notes} tone="note" />
			</div>
		</details>
	{/if}
	<button type="submit" class="sr-only" tabindex="-1" aria-hidden="true"></button>
</form>
