<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { formatNumber, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { maybeAStrangers, setByLabel, type AccountEvent, type SecondStep } from './accounts';

	/** What they prove after the password: the authenticator app and the recovery codes. */
	let { factors, events }: { factors: SecondStep[]; events: AccountEvent[] } = $props();
</script>

<Card title={m.acct_second_step()} flush>
	<Table.Root class={IN_CARD}>
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				<Table.Head>{m.acct_col_way()}</Table.Head>
				<Table.Head class="hidden sm:table-cell">{m.acct_col_set_by()}</Table.Head>
				<Table.Head class="hidden md:table-cell">{m.acct_col_added()}</Table.Head>
				<Table.Head class="text-right">{m.acct_col_used()}</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each factors as factor (factor.id)}
				<Table.Row data-testid="second-step">
					<Table.Cell>
						<div class="grid min-w-0 leading-tight">
							<span class="font-medium">
								{factor.kind === 'totp' ? m.acct_factor_totp() : m.acct_factor_codes()}
							</span>
							{#if factor.codes_left !== null}
								<span class="text-sm text-gray-11">
									{m.acct_factor_codes_left({ count: formatNumber(factor.codes_left) })}
								</span>
							{:else if factor.name}
								<span class="truncate text-sm text-gray-11">{factor.name}</span>
							{/if}
							{#if factor.before_proof}
								<!-- Somebody who had the address before its owner may have set it up. -->
								<span class="text-sm text-warning-text">{m.acct_factor_before_proof()}</span>
							{:else if maybeAStrangers(factor, events)}
								<span class="text-sm text-warning-text">{m.acct_factor_since_reported()}</span>
							{/if}
						</div>
					</Table.Cell>
					<Table.Cell class="hidden text-gray-11 sm:table-cell">
						{setByLabel(factor.set_by)}
					</Table.Cell>
					<Table.Cell class="hidden text-gray-11 md:table-cell">
						{shortDate(factor.created_at)}
					</Table.Cell>
					<Table.Cell class="text-right text-gray-11">
						{#if factor.last_used_at}
							<RelativeTime iso={factor.last_used_at} />
						{:else}
							—
						{/if}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</Card>
