<script lang="ts">
	import { approvalsQuery } from '#lib/features/approvals/api.js';
	import { billingSummaryQuery } from '#lib/features/billing/api.js';
	import { projectAuthQuery } from '#lib/features/enduser/api.js';
	import { projectSummaryQuery } from '#lib/features/projects/summary.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { pulse } from '#lib/features/shell/pulse.svelte.js';
	import { brokenPillars, needsOf } from '#lib/features/today/model.js';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';

	/**
	 * Draws nothing. On every page of a project it keeps `pulse` current: how many things need
	 * this person (the header's count) and which pillars are broken (a dot in the sidebar). Today
	 * asks the same questions and gets them from the cache.
	 */
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const env = $derived(shell.environment);
	const admin = $derived(shell.can('admin'));

	const summary = createQuery(() => ({
		...projectSummaryQuery(project.id, env?.id),
		enabled: Boolean(env)
	}));
	// Backups are those of production, whichever environment is looked at.
	const production = $derived(shell.environments.find((one) => one.kind === 'production'));
	const kept = createQuery(() => ({
		...projectSummaryQuery(project.id, production?.id),
		enabled: Boolean(production) && !project.app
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

	$effect(() => {
		pulse.broken = brokenPillars(summary.data);
		pulse.needs = summary.data
			? needsOf({
					summary: summary.data,
					approvals: (approvals.data?.pages.flatMap((p) => p.data) ?? []).filter(
						(a) => a.resource.project_id === project.id
					),
					awaitingReview: admin ? (billing.data?.awaiting_review ?? 0) : 0
				}).length
			: null;
	});
	$effect(() => {
		pulse.disks = (kept.data?.compute?.disks ?? 0) > 0;
	});
	$effect(() => () => {
		pulse.broken = [];
		pulse.needs = null;
		pulse.disks = false;
	});
</script>
