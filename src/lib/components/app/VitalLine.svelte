<script lang="ts">
	import { approvalsQuery } from '#lib/features/approvals/api.js';
	import { billingSummaryQuery } from '#lib/features/billing/api.js';
	import { projectAuthQuery } from '#lib/features/enduser/api.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { projectSummaryQuery } from '#lib/features/projects/summary.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { pulse } from '#lib/features/shell/pulse.svelte.js';
	import {
		brokenPillars,
		needsOf,
		vitalState,
		type VitalState
	} from '#lib/features/today/model.js';
	import { compactMoney, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import type { ResolvedPathname } from '$app/types';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';

	/**
	 * One line on top of every page of a project: whether it is alive, and its few live numbers.
	 * Each number leads to its pillar. Nothing here has a colour unless it is a state: moss for
	 * alive, red for what is broken. On Today it is the page's headline (`lead`).
	 */
	let { lead = false }: { lead?: boolean } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const env = $derived(shell.environment);
	const admin = $derived(shell.can('admin'));

	const summary = createQuery(() => ({
		...projectSummaryQuery(project.id, env?.id),
		enabled: Boolean(env)
	}));
	const auth = createQuery(() => ({
		...projectAuthQuery(project.id),
		enabled: shell.has('auth')
	}));
	// Billing follows sign-in: while that is off the API refuses the question (409), so do not ask.
	const billing = createQuery(() => ({
		...billingSummaryQuery(project.id, env?.id),
		enabled: shell.has('billing') && auth.data?.enabled === true
	}));
	const approvals = createInfiniteQuery(() => ({
		...approvalsQuery(ws.id, 'pending', project.id),
		enabled: shell.has('approvals') && admin
	}));

	const state = $derived(summary.data ? vitalState(summary.data) : undefined);
	const broken = $derived(brokenPillars(summary.data));
	const needs = $derived(
		needsOf({
			summary: summary.data,
			approvals: (approvals.data?.pages.flatMap((p) => p.data) ?? []).filter(
				(a) => a.resource.project_id === project.id
			),
			awaitingReview: admin ? (billing.data?.awaiting_review ?? 0) : 0
		})
	);
	$effect(() => {
		pulse.broken = broken;
		pulse.needs = summary.data ? needs.length : null;
	});
	$effect(() => () => {
		pulse.broken = [];
		pulse.needs = null;
	});

	const STATE: Record<VitalState, { label: () => string; dot: string }> = {
		alive: { label: m.vital_alive, dot: 'dot text-moss' },
		deploying: { label: m.vital_deploying, dot: 'dot text-ink' },
		asleep: { label: m.vital_asleep, dot: 'dot dot-hollow text-graphite' },
		broken: { label: m.vital_broken, dot: 'dot text-red' },
		empty: { label: m.vital_empty, dot: '' }
	};

	type Figure = {
		id: string;
		href: ResolvedPathname;
		/** The number, when there is one, then the word that says what it counts. */
		value?: string;
		word: string;
		wrong?: boolean;
	};
	const figures = $derived.by<Figure[]>(() => {
		const list: Figure[] = [];
		const slug = ws.slug;
		const compute = summary.data?.compute;
		const database = summary.data?.database;
		if (env && compute && compute.services > 0) {
			const href = to.compute(slug, project.id, env.name);
			if (compute.failed > 0)
				list.push({
					id: 'compute',
					href,
					word: m.vital_services_failed({ failed: compute.failed, total: compute.services }),
					wrong: true
				});
			else
				list.push({
					id: 'compute',
					href,
					value: formatNumber(compute.services),
					word: compute.services === 1 ? m.vital_service() : m.vital_services()
				});
		}
		if (env && database) {
			const href = to.database(slug, project.id, env.name);
			if (database.status === 'failed')
				list.push({ id: 'database', href, word: m.vital_database_failed(), wrong: true });
			else
				list.push({
					id: 'database',
					href,
					value: bytes(database.size_bytes ?? 0),
					word: m.vital_database()
				});
		}
		const users = auth.data?.users.total ?? 0;
		if (users > 0)
			list.push({
				id: 'auth',
				href: to.projectAuth(slug, project.id),
				value: formatNumber(users),
				word: users === 1 ? m.vital_user() : m.vital_users()
			});
		const revenue = billing.data?.revenue.last_30d ?? 0;
		if (revenue > 0)
			list.push({
				id: 'billing',
				href: to.projectBilling(slug, project.id),
				value: compactMoney(revenue, billing.data!.currency),
				word: m.vital_revenue()
			});
		return list;
	});
</script>

<div
	class={cn('shrink-0 px-(--edge)', lead ? 'pt-6 text-lg sm:pt-7 sm:text-xl' : 'text-[13px]')}
	role="status"
	aria-label={m.vital_label({ project: project.name })}
	data-testid="vital-line"
>
	<div class={cn('relative', lead ? 'min-h-7' : 'h-10')}>
		{#if state}
			{@const view = STATE[state]}
			{#if view.dot}
				<span class={cn('hang', view.dot, lead && 'top-3! sm:top-3.5!')} aria-hidden="true"></span>
			{/if}
			<p
				class={cn(
					'flex h-full items-center whitespace-nowrap',
					lead
						? 'flex-wrap gap-x-5 gap-y-1 sm:gap-x-7'
						: '[scrollbar-width:none] gap-x-5 overflow-x-auto max-sm:mask-r-from-[calc(100%-2rem)]'
				)}
			>
				<span class={cn('font-semibold', state === 'broken' && 'text-danger-text')}>
					{view.label()}
				</span>
				{#each figures as figure (figure.id)}
					<a
						href={figure.href}
						class={cn(
							'rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring',
							figure.wrong ? 'font-medium text-danger-text' : 'text-gray-11'
						)}
					>
						{#if figure.value}<span class="font-medium text-foreground">{figure.value}</span>{/if}
						{figure.word}
					</a>
				{/each}
			</p>
		{/if}
	</div>
</div>
