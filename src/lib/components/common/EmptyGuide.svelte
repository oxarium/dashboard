<script lang="ts" module>
	export type GuideStep = { title: string; body: string };
</script>

<script lang="ts">
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import type { NavIconName } from '#lib/features/shell/nav-icons.js';
	import type { Snippet } from 'svelte';
	import CopyButton from './CopyButton.svelte';
	import { scrollFocus } from './scroll-focus.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * A list page with nothing on it yet: one card that names what is missing, then how the
	 * first one comes about in (up to) three steps, and a line to copy when the work happens
	 * outside the console. The page's own action stays in its header; `action` is only for a
	 * page whose header has none.
	 */
	let {
		icon,
		title,
		note,
		steps = [],
		code,
		codeLabel,
		action,
		rows
	}: {
		icon: NavIconName;
		title: string;
		note?: string;
		steps?: GuideStep[];
		code?: string;
		codeLabel?: string;
		action?: Snippet;
		/** More ways to begin, each a row under the line to copy. */
		rows?: Snippet;
	} = $props();
	const headingId = $props.id();
</script>

<section aria-labelledby={headingId} class="overflow-hidden card" data-testid="empty-guide">
	<header class="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 sm:px-6">
		<span
			class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-gray-2 text-gray-11"
			aria-hidden="true"
		>
			<NavIcon name={icon} class="size-4" />
		</span>
		<div class="grid min-w-0 flex-1 basis-48 gap-0.5">
			<h2 id={headingId} class="text-[15px] font-semibold">{title}</h2>
			{#if note}<p class="text-sm text-gray-11">{note}</p>{/if}
		</div>
		{@render action?.()}
	</header>
	{#if steps.length > 0}
		<ol
			class="grid border-t border-line md:grid-cols-3 [&>li]:border-line max-md:[&>li+li]:border-t md:[&>li+li]:border-l"
		>
			{#each steps as step, i (step.title)}
				<li class="grid content-start gap-1 px-5 pt-4 pb-5 sm:px-6">
					<span class="font-display text-[28px] leading-9 text-gray-10" aria-hidden="true">
						{i + 1}
					</span>
					<h3 class="mt-2 text-sm font-semibold">{step.title}</h3>
					<p class="text-sm text-gray-11">{step.body}</p>
				</li>
			{/each}
		</ol>
	{/if}
	{#if code}
		<div class="flex items-center gap-3 border-t border-line py-2 pr-3 pl-5 sm:pl-6">
			<code
				class="min-w-0 flex-1 [scrollbar-width:thin] overflow-x-auto rounded py-1.5 font-mono text-[13px] whitespace-nowrap text-gray-11 outline-none focus-visible:ring-2 focus-visible:ring-ring"
				use:scrollFocus={m.code_scroll_region()}
			>
				{code}
			</code>
			<CopyButton
				value={code}
				variant="ghost"
				size="icon-sm"
				{...codeLabel ? { label: codeLabel } : {}}
			/>
		</div>
	{/if}
	{@render rows?.()}
</section>
