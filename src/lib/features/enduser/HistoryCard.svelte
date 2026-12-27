<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { dayTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import { eventText, type AccountEvent } from './accounts';

	/** What happened to an account or a person, the newest first. */
	let {
		events,
		action,
		acts = () => false
	}: {
		events: AccountEvent[];
		/** What can be done about an event, for those that `acts` names. */
		action?: Snippet;
		acts?: (event: AccountEvent) => boolean;
	} = $props();
</script>

<Card title={m.acct_events()} flush>
	<Table.Root class={IN_CARD}>
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				<Table.Head class="w-32">{m.acct_col_when()}</Table.Head>
				<Table.Head>{m.acct_col_what()}</Table.Head>
				{#if action}
					<Table.Head class="hidden w-12 sm:table-cell">
						<span class="sr-only">{m.field_actions()}</span>
					</Table.Head>
				{/if}
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each events as event (event.id)}
				<Table.Row data-testid="account-event">
					<Table.Cell class="text-gray-11 tabular-nums">{dayTime(event.at)}</Table.Cell>
					<Table.Cell class="whitespace-normal">
						{eventText(event)}
						<!-- On a phone what can be done about it stands under it. -->
						{#if action && acts(event)}
							<span class="block pt-1.5 sm:hidden">{@render action()}</span>
						{/if}
					</Table.Cell>
					{#if action}
						<Table.Cell class="hidden text-right sm:table-cell">
							{#if acts(event)}{@render action()}{/if}
						</Table.Cell>
					{/if}
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</Card>
