<script lang="ts">
	import type { AuditEvent } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { now } from '#lib/components/common/now.svelte.js';
	import { actionLabel } from '#lib/features/audit/actions.js';
	import { dateTime, shortDate, timeOfDay } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { groupByDay, type DayGroup } from './days.js';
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
		['data_api.', DatabaseIcon],
		['domain.', GlobeIcon],
		['token.', KeyRoundIcon],
		['member.', UsersIcon],
		['auth.', UsersIcon],
		['user.', UsersIcon],
		['approval.', ShieldCheckIcon],
		['variable.', SlidersIcon],
		['environment.', SlidersIcon],
		['billing.', CreditCardIcon]
	];
	const iconOf = (action: string): Component =>
		ICONS.find(([prefix]) => action.startsWith(prefix))?.[1] ?? ActivityIcon;

	// Headings and the relative times under them read the same clock in the viewer's zone. Under
	// an earlier day's heading a row gives its clock time: "2 days ago" under "Yesterday" (36 h
	// rounds up) reads as a contradiction.
	const days = $derived(groupByDay(events, now.current, max));
	const dayName = (day: DayGroup) =>
		day.kind === 'today'
			? m.today_day_today()
			: day.kind === 'yesterday'
				? m.today_yesterday()
				: shortDate(day.first);
</script>

<div class="@container grid gap-1 pb-2" data-testid="today-timeline">
	{#each days as day (day.key)}
		<h3 class="px-5 pt-3 pb-1 text-xs font-medium text-gray-11">{dayName(day)}</h3>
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
							'flex min-h-9 items-start gap-2 px-5 py-2 text-[13px] leading-5 outline-none hover:bg-gray-3 focus-visible:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
							openId === id && 'bg-gray-3'
						)}
					>
						<Icon class="mt-0.5 size-4 shrink-0 text-gray-11" aria-hidden="true" />
						<!-- What, then who and when; once the row is full, who and when go under it. -->
						<span class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
							<span class="min-w-0 font-medium">{actionLabel(event.action)}</span>
							{#if event.resource?.name}
								<code
									class="hidden min-w-0 shrink-[2] truncate font-mono text-xs text-gray-11 @md:inline"
								>
									{event.resource.name}
								</code>
							{/if}
							{#if times > 1}<span class="shrink-0 text-gray-11 tabular-nums">×{times}</span>{/if}
							<span class="flex min-w-0 items-center gap-1 text-gray-11">
								<span class="flex min-w-0" title={event.actor.name}>
									<ActorLabel actor={event.actor} />
								</span>
								<span class="shrink-0" aria-hidden="true">·</span>
								{#if day.kind === 'today'}
									<span class="shrink-0 whitespace-nowrap">
										<RelativeTime iso={event.occurred_at} />
									</span>
								{:else}
									<time
										datetime={event.occurred_at}
										data-tooltip={dateTime(event.occurred_at)}
										class="shrink-0 whitespace-nowrap tabular-nums"
									>
										{timeOfDay(event.occurred_at)}
									</time>
								{/if}
							</span>
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/each}
</div>
