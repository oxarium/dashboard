<script lang="ts" module>
	export type Start = 'git' | 'computer';
</script>

<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import GitBranchIcon from '@lucide/svelte/icons/git-branch';
	import LaptopIcon from '@lucide/svelte/icons/laptop';
	import LayoutGridIcon from '@lucide/svelte/icons/layout-grid';

	/** The ways a project begins. An app of the store is one too, and is chosen over there. */
	let {
		value = $bindable(),
		apps,
		onleave
	}: { value: Start; apps?: ResolvedPathname | undefined; onleave: () => void } = $props();

	const TILE =
		'relative grid cursor-pointer content-start gap-2 rounded-lg border border-input bg-sheet p-3 text-[13px] leading-[1.125rem] font-medium';
</script>

<fieldset>
	<legend class="mb-1.5 text-sm font-medium">{m.projects_start_from()}</legend>
	<div class="grid auto-cols-fr grid-flow-col gap-2">
		{#snippet way(option: Start, label: string, Icon: typeof GitBranchIcon)}
			<label
				class="{TILE} has-checked:border-accent-9 has-checked:bg-accent-subtle has-focus-visible:ring-2 has-focus-visible:ring-ring"
			>
				<input
					type="radio"
					name="project-start"
					value={option}
					bind:group={value}
					class="sr-only"
				/>
				<Icon class="size-4.5 text-gray-11" aria-hidden="true" />
				{label}
			</label>
		{/snippet}
		{@render way('git', m.projects_start_git(), GitBranchIcon)}
		{@render way('computer', m.projects_start_computer(), LaptopIcon)}
		{#if apps}
			<a
				href={apps}
				class="{TILE} outline-none hover:bg-gray-2 focus-visible:ring-2 focus-visible:ring-ring"
				onclick={onleave}
			>
				<LayoutGridIcon class="size-4.5 text-gray-11" aria-hidden="true" />
				{m.projects_start_app()}
				<ArrowRightIcon class="absolute top-3 right-3 size-3.5 text-gray-10" aria-hidden="true" />
			</a>
		{/if}
	</div>
</fieldset>
