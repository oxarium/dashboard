<script lang="ts">
	import type { AuditEvent } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { actionLabel } from '#lib/features/audit/actions.js';
	import { dateTime, shortDate, timeOfDay } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import ActivityIcon from '@lucide/svelte/icons/activity';
	import BoxIcon from '@lucide/svelte/icons/box';
	import CreditCardIcon from '@lucide/svelte/icons/credit-card';
	import DatabaseIcon from '@lucide/svelte/icons/database';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import RocketIcon from '@lucide/svelte/icons/rocket';
	import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
	import SlidersIcon from '@lucide/svelte/icons/sliders-horizontal';
	import UsersIcon from '@lucide/svelte/icons/users';
	import type { Component } from 'svelte';

	/**
	 * What changed, newest first, under a heading per day. A run of the same change to the same
	 * thing is one row with a count. Who and when sit right after the words, not at the far edge.
	 */
	let {
		events,
		href,
		openId,
		max = 8
	}: {
		events: AuditEvent[];
		href: (event: AuditEvent) => string;
		openId: string | null;
		max?: number;
	} = $props();

	const ICONS: [string, Component][] = [
		['deployment.', RocketIcon],
		['service.', BoxIcon],
		['database.', DatabaseIcon],
		['workspace_database.', DatabaseIcon],
		['domain.', GlobeIcon],
		['token.', KeyRoundIcon],
		['member.', UsersIcon],
		['approval.', ShieldCheckIcon],
		['variable.', SlidersIcon],
		['environment.', SlidersIcon],
		['billing.', CreditCardIcon]
	];
	const iconOf = (action: string): Component =>
		ICONS.find(([prefix]) => action.startsWith(prefix))?.[1] ?? ActivityIcon;

	const dayKey = (iso: string) => new Date(iso).toDateString();
	function dayName(iso: string): string {
		const day = dayKey(iso);
		if (day === new Date().toDateString()) return m.today_day_today();
		if (day === new Date(Date.now() - 86_400_000).toDateString()) return m.today_yesterday();
		return shortDate(iso);
	}

	type Item = { event: AuditEvent; times: number };
	const days = $derived.by(() => {
		const items: Item[] = [];
		for (const event of events) {
			const last = items.at(-1);
			if (
				last &&
				last.event.action === event.action &&
				last.event.resource?.name === event.resource?.name &&
				dayKey(last.event.occurred_at) === dayKey(event.occurred_at)
			)
				last.times += 1;
			else items.push({ event, times: 1 });
		}
		// Under an earlier day's heading a row gives its clock time: "2 days ago" under "Yesterday"
		// (36 h rounds up) reads as a contradiction.
		const today = new Date().toDateString();
		const groups: { key: string; name: string; today: boolean; items: Item[] }[] = [];
		for (const item of items.slice(0, max)) {
			const key = dayKey(item.event.occurred_at);
			const group = groups.at(-1);
			if (group?.key === key) group.items.push(item);
			else
				groups.push({
					key,
					name: dayName(item.event.occurred_at),
					today: key === today,
					items: [item]
				});
		}
		return groups;
	});
</script>

<div class="@container grid gap-1 pb-2" data-testid="today-timeline">
	{#each days as day (day.key)}
		<h3 class="px-5 pt-3 pb-1 text-xs font-medium text-gray-11">{day.name}</h3>
		<ul>
			{#each day.items as { event, times } (event.id)}
				{@const Icon = iconOf(event.action)}
				{@const id = `event-${event.id}`}
				<li>
					<a
						href={href(event)}
						data-row
						data-sveltekit-reset="false"
						aria-current={openId === id ? 'true' : undefined}
						class={cn(
							'flex h-9 items-center gap-2 px-5 text-[13px] leading-5 outline-none hover:bg-gray-3 focus-visible:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
							openId === id && 'bg-gray-3'
						)}
					>
						<Icon class="size-4 shrink-0 text-gray-11" aria-hidden="true" />
						<span class="min-w-0 shrink truncate font-medium">{actionLabel(event.action)}</span>
						{#if event.resource?.name}
							<code
								class="hidden min-w-0 shrink-[2] truncate font-mono text-xs text-gray-11 @md:inline"
							>
								{event.resource.name}
							</code>
						{/if}
						{#if times > 1}<span class="shrink-0 text-gray-11 tabular-nums">×{times}</span>{/if}
						<span class="flex shrink-0 items-center gap-1 text-gray-11">
							<span class="max-w-20 truncate"><ActorLabel actor={event.actor} /></span>
							·
							{#if day.today}
								<RelativeTime iso={event.occurred_at} />
							{:else}
								<time
									datetime={event.occurred_at}
									data-tooltip={dateTime(event.occurred_at)}
									class="whitespace-nowrap tabular-nums"
								>
									{timeOfDay(event.occurred_at)}
								</time>
							{/if}
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/each}
</div>
