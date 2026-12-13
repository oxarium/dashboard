<script lang="ts">
	import type { DatabaseAnnotation } from '#lib/api/types.js';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { ANNOTATION_KIND, settingChanges } from './annotations';

	/**
	 * What changed a database's behaviour (#34) in the range its graphs show, newest first: the
	 * same events the graphs mark, with the old and new values of settings spelled out.
	 */
	let { annotations }: { annotations: DatabaseAnnotation[] } = $props();

	const SHOWN = 8;
	let all = $state(false);
	const newest = $derived([...annotations].reverse());
	const shown = $derived(all ? newest : newest.slice(0, SHOWN));
</script>

<section aria-labelledby="db-changes" class="grid gap-3">
	<div class="grid gap-0.5">
		<h3 id="db-changes" class="text-sm font-semibold">{m.db_changes()}</h3>
		<p class="text-xs text-gray-11">{m.db_changes_body()}</p>
	</div>

	{#if newest.length === 0}
		<p class="card px-4 py-3 text-sm text-gray-11">{m.db_changes_empty()}</p>
	{:else}
		<ol class="divide-y card" data-testid="db-changes">
			{#each shown as annotation, index (`${annotation.at}-${index}`)}
				{@const kind = ANNOTATION_KIND[annotation.kind]}
				{@const Icon = kind.icon}
				<li class="flex items-start gap-3 px-4 py-2.5 text-sm">
					<Icon
						class={cn('mt-0.5 size-4 shrink-0 text-gray-11', kind.danger && 'text-danger-text')}
						aria-hidden="true"
					/>
					<div class="grid min-w-0 flex-1 gap-0.5">
						<p class="break-words">
							<span class="font-medium">{kind.label()}</span>
							<span class="text-gray-11">· {annotation.summary}</span>
						</p>
						{#each settingChanges(annotation) as line (line)}
							<p class="text-xs text-gray-11 tabular-nums">{line}</p>
						{/each}
					</div>
					<RelativeTime iso={annotation.at} class="shrink-0 text-xs text-gray-11" />
				</li>
			{/each}
		</ol>
		{#if !all && newest.length > SHOWN}
			<button
				type="button"
				class="justify-self-start text-sm text-accent-text hover:underline"
				onclick={() => (all = true)}
			>
				{m.db_changes_more({ count: formatNumber(newest.length) })}
			</button>
		{/if}
	{/if}
</section>
