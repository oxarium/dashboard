import type { Analytics } from './api';

/**
 * The user and revenue numbers are counted about once an hour (insights.md AN-02), and not at
 * all while the workspace's database sleeps. A count older than this is behind: it says its age.
 */
export const BEHIND_MS = 2 * 3_600_000;

export type Age = { of: 'users' | 'revenue'; at: string };

/**
 * The counts on screen that are behind, each with when it was counted. A number that is not
 * shown has no age to tell; a server from before AN-02 sends no `numbers_as_of` at all.
 */
export function agesBehind(data: Analytics, nowMs: number): Age[] {
	const asOf = (data as Partial<Pick<Analytics, 'numbers_as_of'>>).numbers_as_of;
	const age = (of: Age['of'], at: string | null | undefined, shown: boolean): Age[] =>
		shown && typeof at === 'string' && nowMs - Date.parse(at) > BEHIND_MS ? [{ of, at }] : [];
	const { totals } = data;
	const users = totals.new_users !== null || totals.active_users !== null;
	const revenue = data.currency !== null && totals.revenue !== null;
	return [...age('users', asOf?.auth, users), ...age('revenue', asOf?.billing, revenue)];
}
