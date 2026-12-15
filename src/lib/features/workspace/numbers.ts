import type { components } from '#lib/api/schema-draft.js';
import { BEHIND_MS } from '#lib/features/analytics/numbers.js';

export type WorkspaceSummary = components['schemas']['WorkspaceSummary'];
type ProjectLine = NonNullable<WorkspaceSummary['by_project']>[number];

export type Figure =
	{ of: 'users' | 'visitors'; value: number } | { of: 'revenue'; value: number; currency: string };

const counted = (of: 'users' | 'visitors', value: number | null | undefined): Figure[] =>
	typeof value === 'number' && value > 0 ? [{ of, value }] : [];
const earned = (value: number | null | undefined, currency: string | null | undefined): Figure[] =>
	typeof value === 'number' && value > 0 && currency ? [{ of: 'revenue', value, currency }] : [];

/**
 * The workspace's numbers worth a word: counted and above zero, one revenue per currency. A part
 * the instance lacks is null, and a server from before WS-06 sends none of them.
 */
export function workspaceFigures(summary: WorkspaceSummary): Figure[] {
	return [
		...counted('users', summary.users?.total),
		...(summary.revenue ?? []).flatMap((line) => earned(line.amount, line.currency)),
		...counted('visitors', summary.traffic?.visitors)
	];
}

/** The same for one project of the summary. */
export function projectFigures(line: ProjectLine | undefined): Figure[] {
	if (!line) return [];
	return [
		...counted('users', line.users),
		...earned(line.revenue, line.currency),
		...counted('visitors', line.visitors)
	];
}

/** When the revenue on screen was counted, if it is shown and behind; else null. */
export function revenueAsOf(summary: WorkspaceSummary, nowMs: number): string | null {
	const shown = workspaceFigures(summary).some((figure) => figure.of === 'revenue');
	const at = summary.as_of;
	return shown && typeof at === 'string' && nowMs - Date.parse(at) > BEHIND_MS ? at : null;
}
