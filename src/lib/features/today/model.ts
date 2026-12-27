// What a project says about itself in one glance: is it alive, and what needs you.
// Pure functions over what the server answered, shared by the vital line and the Today page.
import type { Approval, ProjectSummary } from '#lib/api/types.js';
import { summaryMoving } from '#lib/features/projects/summary.js';

/** Asleep and empty have no colour; only alive, and what is wrong, do. */
export type VitalState = 'alive' | 'deploying' | 'asleep' | 'broken' | 'empty';

type Summary = Pick<ProjectSummary, 'compute' | 'database' | 'databases'>;

/** The pillars that are broken right now, by the id of their line in the sidebar. */
export function brokenPillars(summary: Summary | undefined): ('compute' | 'database')[] {
	if (!summary) return [];
	const compute = summary.compute;
	// A new deployment that failed leaves the release before it serving: that is not down, it
	// waits for a person ("Needs you"). It is broken only when nothing of an earlier one is left.
	const serving = compute ? compute.running > 0 || compute.sleeping > 0 : false;
	const failedDeploy = compute?.latest_deployment?.status === 'failed' && !serving;
	return [
		...(compute && (compute.failed > 0 || failedDeploy) ? (['compute'] as const) : []),
		...(summary.database?.status === 'failed' ? (['database'] as const) : [])
	];
}

export function vitalState(summary: Summary): VitalState {
	const compute = summary.compute;
	const database = summary.database;
	const broken = brokenPillars(summary);
	// A first deployment that failed says so in its own place. Nothing that ran is broken by it.
	const never = compute && compute.failed === 0 && !compute.active_deployment;
	if (broken.length > 0) return never && !broken.includes('database') ? 'empty' : 'broken';
	if (summaryMoving(summary)) return 'deploying';
	if ((compute?.running ?? 0) > 0) return 'alive';
	if ((compute?.sleeping ?? 0) > 0) return 'asleep';
	// Nothing deployed yet: the database has its own card, and does not make the project run.
	if (compute?.services === 0) return 'empty';
	if (database?.status === 'ready') return 'alive';
	if (database?.status === 'sleeping') return 'asleep';
	return 'empty';
}

/** One thing that waits for a person, or is broken. `id` is what the URL holds when it is open. */
export type Need =
	| { kind: 'approval'; id: string; approval: Approval }
	| { kind: 'deploy'; id: string; number: number; message: string | null }
	| { kind: 'services'; id: string; count: number }
	| { kind: 'database'; id: string; message: string | null }
	| { kind: 'payments'; id: string; count: number };

/** Broken things first (they are down now), then what waits, oldest request first. */
export function needsOf(input: {
	summary: Summary | undefined;
	approvals: Approval[];
	awaitingReview: number;
}): Need[] {
	const { summary, approvals, awaitingReview } = input;
	const needs: Need[] = [];
	const compute = summary?.compute;
	if (summary?.database?.status === 'failed')
		needs.push({ kind: 'database', id: 'database', message: summary.database.status_message });
	if (compute && compute.failed > 0)
		needs.push({ kind: 'services', id: 'services', count: compute.failed });
	const latest = compute?.latest_deployment;
	if (latest?.status === 'failed')
		needs.push({
			kind: 'deploy',
			id: `deploy-${latest.id}`,
			number: latest.number,
			message: latest.status_message
		});
	for (const approval of [...approvals].sort((a, b) =>
		a.requested_at.localeCompare(b.requested_at)
	))
		needs.push({ kind: 'approval', id: `approval-${approval.id}`, approval });
	if (awaitingReview > 0) needs.push({ kind: 'payments', id: 'payments', count: awaitingReview });
	return needs;
}

/** Broken is red; the rest waits for you (amber). */
export const needTone = (need: Need): 'broken' | 'waiting' =>
	need.kind === 'approval' || need.kind === 'payments' ? 'waiting' : 'broken';
