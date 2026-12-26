<script lang="ts">
	import type { Project } from '#lib/api/types.js';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import AppLogo from '#lib/features/apps/AppLogo.svelte';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * A project in the workspace's grid: its name and slug, what needs someone (alerts that fire,
	 * approvals that wait), and its numbers when it has any. An installed app has its own logo. The
	 * whole card opens the project.
	 */
	let {
		project,
		href,
		waiting = 0,
		firing = 0,
		figures = []
	}: {
		project: Pick<Project, 'id' | 'name' | 'slug' | 'app'>;
		href: string;
		/** Approvals waiting in it. */
		waiting?: number;
		/** Alerts firing in it. */
		firing?: number;
		/** Its counted numbers, each a figure and its word. */
		figures?: { id: string; value: string; word: string }[];
	} = $props();
</script>

<li
	class="relative grid content-start gap-3 rounded-lg border border-line bg-sheet p-4 shadow-(--elev-sm) transition-colors focus-within:ring-2 focus-within:ring-ring hover:border-line-strong"
	data-surface="card"
	data-testid="project-card"
>
	<div class="flex items-start gap-3">
		<AppLogo name={project.name} src={project.app?.logo_url ?? null} seed={project.id} />
		<div class="grid min-w-0 flex-1 gap-0.5">
			<a
				{href}
				class="truncate font-medium outline-none after:absolute after:inset-0 after:rounded-lg"
			>
				{project.name}
			</a>
			<span class="truncate font-mono text-[13px] text-gray-11">{project.slug}</span>
		</div>
		{#if firing > 0}
			<StatePill tone="broken">{m.overview_firing_count({ count: firing })}</StatePill>
		{:else if waiting > 0}
			<StatePill tone="waiting">{m.overview_waiting_count({ count: waiting })}</StatePill>
		{/if}
	</div>
	{#if figures.length > 0}
		<span
			class="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-gray-11"
			data-testid="project-numbers"
		>
			{#each figures as figure (figure.id)}
				<span><span class="font-medium text-foreground">{figure.value}</span> {figure.word}</span>
			{/each}
		</span>
	{/if}
</li>
