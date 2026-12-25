<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import type { DataApiObject } from './api';
	import { CLOSED_REASON, OBJECT_STATE, isUnprotected, objectStateText } from './labels';

	/**
	 * What the Data API opens of a database, and what stays closed with its reason: read before a
	 * switch, and before an agent's request is approved.
	 *
	 * No inner scroll: a list here must never look complete when it is not. The dialog around it
	 * scrolls, its buttons stay. What opens shows its first names and the count of the rest; what
	 * stays closed is one line until opened.
	 */
	let { objects }: { objects: DataApiObject[] } = $props();

	const groups = $derived(
		(['open', 'no_policy', 'closed'] as const)
			.map((state) => ({ state, items: objects.filter((o) => o.state === state) }))
			.filter((group) => group.items.length > 0)
	);
	/** Names shown of what opens before "Show N more". */
	const FIRST = 8;
	let expanded = $state<Partial<Record<DataApiObject['state'], boolean>>>({});
	/**
	 * Closed for a reason the project can fix (RLS off, its grants taken away): the tables people
	 * will miss in their app, so they are listed without unfolding; the rest behind "Show N more".
	 */
	const fixable = (o: DataApiObject) => o.reason === 'rls_off' || o.reason === 'revoked';
	const name = (o: DataApiObject) =>
		`${o.schema}.${o.name}${o.kind === 'function' ? `(${o.signature ?? ''})` : ''}`;
</script>

{#snippet list(items: DataApiObject[])}
	<ul class="grid gap-1 text-[13px]">
		{#each items as item (name(item))}
			<li class="flex items-baseline gap-3">
				<span class="min-w-0 flex-1 truncate font-mono" title={name(item)}>{name(item)}</span>
				{#if isUnprotected(item)}
					<span class="shrink-0 text-red">{objectStateText(item)}</span>
				{:else if item.reason}
					<span class="shrink-0 text-gray-11">{CLOSED_REASON[item.reason]()}</span>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

<div class="grid gap-4" data-testid="data-api-preview">
	{#each groups as group (group.state)}
		{@const word = OBJECT_STATE[group.state]}
		{@const missed = group.items.filter(fixable)}
		{#if group.state === 'closed' && missed.length > 0}
			{@const all = [...missed, ...group.items.filter((o) => !fixable(o))]}
			{@const shown = expanded.closed ? all : missed.slice(0, FIRST)}
			<section
				aria-labelledby="data-api-group-closed"
				class="grid gap-1.5"
				data-testid="data-api-group-closed"
			>
				<h3 id="data-api-group-closed" class="flex items-center gap-2 text-sm font-medium">
					<span class={word.dot} aria-hidden="true"></span>
					{word.label()}
					<span class="font-normal text-gray-11 tabular-nums">{group.items.length}</span>
				</h3>
				{@render list(shown)}
				{#if shown.length < all.length}
					<Button
						variant="link"
						size="sm"
						class="justify-self-start"
						onclick={() => (expanded.closed = true)}
					>
						{m.data_api_show_more({ count: all.length - shown.length })}
					</Button>
				{/if}
			</section>
		{:else if group.state === 'closed'}
			<details class="group grid gap-1.5" data-testid="data-api-group-closed">
				<summary class="flex cursor-pointer items-center gap-2 text-sm font-medium select-none">
					<span class={word.dot} aria-hidden="true"></span>
					{word.label()}
					<span class="font-normal text-gray-11 tabular-nums">{group.items.length}</span>
					<!-- It opens: the chevron says so, and turns when open. -->
					<ChevronDownIcon
						class="size-4 text-gray-10 transition-transform group-open:rotate-180"
						aria-hidden="true"
					/>
				</summary>
				{@render list(group.items)}
			</details>
		{:else}
			{@const shown = expanded[group.state] ? group.items : group.items.slice(0, FIRST)}
			<section aria-labelledby="data-api-group-{group.state}" class="grid gap-1.5">
				<h3 id="data-api-group-{group.state}" class="flex items-center gap-2 text-sm font-medium">
					<span class={word.dot} aria-hidden="true"></span>
					{word.label()}
					<span class="font-normal text-gray-11 tabular-nums">{group.items.length}</span>
				</h3>
				{@render list(shown)}
				{#if shown.length < group.items.length}
					<Button
						variant="link"
						size="sm"
						class="justify-self-start"
						onclick={() => (expanded[group.state] = true)}
					>
						{m.data_api_show_more({ count: group.items.length - shown.length })}
					</Button>
				{/if}
			</section>
		{/if}
	{/each}
</div>
