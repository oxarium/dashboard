<script lang="ts" module>
	/** Native selects of the analytics sections: one height and frame. */
	export const SELECT =
		'h-8 rounded-md border border-line-strong bg-surface px-2 text-[13px] text-foreground';
	export const INPUT =
		'h-8 rounded-md border border-line-strong bg-surface px-2 text-[13px] text-foreground placeholder:text-gray-10';
</script>

<script lang="ts">
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import {
		DIMENSIONS,
		FILTER_OPS,
		PROP_KEY,
		RANGES,
		VALUELESS,
		filterValue,
		type FilterOp
	} from './api';
	import { DIMENSION_LABEL, OP_LABEL, RANGE_LABEL, filterText } from './labels';
	import { scope } from './scope.svelte.js';

	/** One row of what scopes the section below it: the period, then the filters. */
	let { filters = true, compare = false }: { filters?: boolean; compare?: boolean } = $props();

	let open = $state(false);
	let field = $state<string>('path');
	let prop = $state('');
	let op = $state<FilterOp>('eq');
	let value = $state('');

	const fieldName = $derived(field === 'prop' ? `prop:${prop.trim()}` : field);
	const valid = $derived(
		(field !== 'prop' || PROP_KEY.test(prop.trim())) &&
			(VALUELESS.has(op) ||
				((op === 'gt' || op === 'lt') && value.trim() !== '' && Number.isFinite(Number(value))) ||
				(op !== 'gt' && op !== 'lt' && value.trim() !== ''))
	);

	function add(event: SubmitEvent) {
		event.preventDefault();
		if (!valid) return;
		scope.add({ field: fieldName, op, value: filterValue(op, value.trim()) });
		value = '';
		open = false;
	}
</script>

<div class="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3" data-testid="analytics-scope">
	<fieldset>
		<legend class="sr-only">{m.analytics_range()}</legend>
		<div class="picks">
			{#each RANGES as option (option)}
				<label class="pick">
					<input
						type="radio"
						name="analytics-v2-range"
						value={option}
						checked={scope.range === option}
						class="sr-only"
						onchange={() => (scope.range = option)}
					/>
					{RANGE_LABEL[option]()}
				</label>
			{/each}
		</div>
	</fieldset>

	{#if compare}
		<label class="flex items-center gap-2 text-[13px] text-gray-11">
			<input
				type="checkbox"
				class="accent-[var(--accent-9)]"
				checked={scope.compare !== 'none'}
				onchange={(event) =>
					(scope.compare = event.currentTarget.checked ? 'previous_period' : 'none')}
			/>
			{m.av2_compare()}
		</label>
	{/if}

	{#if filters}
		<ul class="flex flex-wrap items-center gap-2" aria-label={m.av2_filters()}>
			{#each scope.filters as filter, i (`${filter.field}/${filter.op}`)}
				<li
					class="flex h-7 items-center gap-1 rounded-md border border-accent-line bg-accent-subtle pr-0.5 pl-2.5 text-[13px] text-accent-text"
					data-testid="analytics-filter"
				>
					<span class="max-w-72 truncate">{filterText(filter)}</span>
					<Button
						variant="ghost"
						size="icon-xs"
						class="text-accent-text hover:bg-accent-line"
						aria-label={m.av2_filter_remove({ filter: filterText(filter) })}
						onclick={() => scope.remove(i)}
					>
						<XIcon />
					</Button>
				</li>
			{/each}
			<li>
				<Popover.Root bind:open>
					<Popover.Trigger class={buttonVariants({ variant: 'outline', size: 'sm' })}>
						<PlusIcon />
						{m.av2_filter_add()}
					</Popover.Trigger>
					<Popover.Content class="w-80" align="start">
						<form class="grid gap-3" onsubmit={add}>
							<label class="grid gap-1 text-[13px]">
								<span class="text-gray-11">{m.av2_filter_field()}</span>
								<select class={SELECT} bind:value={field}>
									{#each DIMENSIONS as dimension (dimension)}
										<option value={dimension}>{DIMENSION_LABEL[dimension]()}</option>
									{/each}
									<option value="prop">{m.av2_filter_property()}</option>
								</select>
							</label>
							{#if field === 'prop'}
								<label class="grid gap-1 text-[13px]">
									<span class="text-gray-11">{m.av2_property_key()}</span>
									<input
										class="{INPUT} font-mono"
										bind:value={prop}
										placeholder="plan"
										autocomplete="off"
										spellcheck="false"
										aria-invalid={prop !== '' && !PROP_KEY.test(prop.trim())}
									/>
								</label>
							{/if}
							<div class="grid grid-cols-[auto_1fr] gap-2">
								<select class={SELECT} bind:value={op} aria-label={m.av2_filter_op()}>
									{#each FILTER_OPS as option (option)}
										<option value={option}>{OP_LABEL[option]()}</option>
									{/each}
								</select>
								{#if !VALUELESS.has(op)}
									<input
										class={INPUT}
										bind:value
										aria-label={m.av2_filter_value()}
										inputmode={op === 'gt' || op === 'lt' ? 'decimal' : 'text'}
										placeholder={op === 'in' || op === 'not_in' ? 'a, b, c' : ''}
										autocomplete="off"
									/>
								{/if}
							</div>
							<Button type="submit" size="sm" disabled={!valid}>{m.av2_filter_apply()}</Button>
						</form>
					</Popover.Content>
				</Popover.Root>
			</li>
		</ul>
	{/if}
</div>
