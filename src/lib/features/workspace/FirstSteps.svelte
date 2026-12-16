<script lang="ts" module>
	export type Step = {
		id: string;
		label: string;
		/** One line on what the step is for. */
		body?: string;
		done: boolean;
		/** Where it is done: a page, or an action on this one (a dialog). */
		href?: string;
		onclick?: () => void;
	};
</script>

<script lang="ts">
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';

	/**
	 * A new workspace's first three steps, each ticked off by what the workspace holds (not by a
	 * click), with how far along it is. Hidden once all are done, or when dismissed in this
	 * browser.
	 */
	let { workspaceId, steps }: { workspaceId: string; steps: Step[] } = $props();

	const KEY = $derived(`first-steps:${workspaceId}`);
	let hidden = $state(false);
	$effect.pre(() => {
		try {
			hidden = localStorage.getItem(KEY) === 'hidden';
		} catch {
			hidden = false;
		}
	});
	function hide() {
		hidden = true;
		try {
			localStorage.setItem(KEY, 'hidden');
		} catch {
			// Private mode: it comes back with the next visit.
		}
	}
	const done = $derived(steps.filter((step) => step.done).length);
	const headingId = $props.id();
</script>

{#if !hidden && done < steps.length}
	<section aria-labelledby={headingId} class="card" data-testid="first-steps">
		<header class="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pt-4 pb-1 sm:px-6">
			<h2 id={headingId} class="mr-auto text-[15px] font-semibold">{m.steps_title()}</h2>
			<span class="text-[13px] text-gray-11 tabular-nums">
				{m.steps_progress({ done, total: steps.length })}
			</span>
			<span
				class="h-1.5 w-28 overflow-hidden rounded-full bg-gray-4"
				role="progressbar"
				aria-label={m.steps_title()}
				aria-valuemin={0}
				aria-valuemax={steps.length}
				aria-valuenow={done}
			>
				<span
					class="block h-full rounded-full bg-foreground transition-[width] duration-200"
					style:width="{(done / steps.length) * 100}%"
				></span>
			</span>
			<button
				type="button"
				class="-mr-2 flex size-8 items-center justify-center rounded-md text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				aria-label={m.steps_hide()}
				data-tooltip={m.steps_hide()}
				onclick={hide}
			>
				<NavIcon name="x" class="size-4" />
			</button>
		</header>
		<ol class="grid gap-x-6 gap-y-1 px-3 pt-2 pb-4 sm:px-4 md:grid-cols-3">
			{#each steps as step, i (step.id)}
				<li data-step={step.id} data-done={step.done || undefined}>
					{#snippet content()}
						{#if step.done}
							<span
								class="mt-2 flex size-6 shrink-0 items-center justify-center rounded-full bg-moss text-sheet"
								aria-hidden="true"
							>
								<CheckIcon class="size-3.5" strokeWidth={3} />
							</span>
						{:else}
							<span
								class="mt-2 flex size-6 shrink-0 items-center justify-center rounded-full border border-line-strong text-xs text-gray-11 tabular-nums"
								aria-hidden="true"
							>
								{i + 1}
							</span>
						{/if}
						<span class="grid min-w-0 gap-0.5 py-2">
							<span
								class={[
									'text-sm font-medium',
									step.done
										? 'text-gray-11 line-through decoration-gray-8'
										: 'text-accent-text group-hover/step:underline group-hover/step:underline-offset-4'
								]}
							>
								{step.label}
								{#if step.done}<span class="sr-only">({m.step_done_sr()})</span>{/if}
							</span>
							{#if step.body}<span class="text-[13px] text-gray-11">{step.body}</span>{/if}
						</span>
						{#if !step.done && (step.href || step.onclick)}
							<ChevronRightIcon
								class="mt-2.5 ml-auto size-4 shrink-0 text-gray-10 group-hover/step:text-accent-text"
								aria-hidden="true"
							/>
						{/if}
					{/snippet}
					{#if step.done || (!step.href && !step.onclick)}
						<span class="flex min-h-11 items-start gap-3 px-2">{@render content()}</span>
					{:else if step.href}
						<a
							href={step.href}
							class="group/step flex min-h-11 items-start gap-3 rounded-lg px-2 outline-none hover:bg-gray-2 focus-visible:ring-2 focus-visible:ring-ring"
						>
							{@render content()}
						</a>
					{:else}
						<button
							type="button"
							onclick={step.onclick}
							class="group/step flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left outline-none hover:bg-gray-2 focus-visible:ring-2 focus-visible:ring-ring"
						>
							{@render content()}
						</button>
					{/if}
				</li>
			{/each}
		</ol>
	</section>
{/if}
