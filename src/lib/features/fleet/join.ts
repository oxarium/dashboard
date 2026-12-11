// "Add server": defaults and the bits of the join flow worth testing on their own.
import type { FleetNode, JoinToken, Pool, SystemWorkload } from '#lib/api/types.js';
import { POOLS } from '#lib/api/types.js';

/** Join command lifetimes offered, in minutes (the API accepts 5–1440). 15 is the default. */
export const JOIN_EXPIRY = [15, 60, 1440] as const;
export type JoinExpiry = (typeof JOIN_EXPIRY)[number];
export const DEFAULT_JOIN_EXPIRY: JoinExpiry = 15;

export function isPool(value: string | null | undefined): value is Pool {
	return (POOLS as readonly string[]).includes(value ?? '');
}

/**
 * Pool to preselect: the one asked for (`?pool=`), else the pool of a workload that cannot be
 * placed, else `system` for the very first server (it runs the platform itself), else `compute`.
 */
export function defaultPool(
	requested: string | null | undefined,
	workloads: Pick<SystemWorkload, 'pool' | 'status'>[] | undefined,
	nodeCount: number | undefined
): Pool {
	if (isPool(requested)) return requested;
	const stuck = workloads?.find((w) => w.status.unschedulable_reason);
	if (stuck) return stuck.pool;
	if (nodeCount === 0) return 'system';
	return 'compute';
}

/** A node that joined with this token: new since the command was shown, in the token's pool. */
export function findJoinedNode(
	nodes: FleetNode[] | undefined,
	known: ReadonlySet<string>,
	token: Pick<JoinToken, 'pool' | 'created_at'>
): FleetNode | undefined {
	// Clocks of browser and server differ a little; a minute of slack is plenty.
	const since = new Date(token.created_at).getTime() - 60_000;
	return nodes?.find(
		(n) =>
			!known.has(n.id) &&
			n.pool === token.pool &&
			n.status !== 'removed' &&
			new Date(n.joined_at).getTime() >= since
	);
}

/** Ids of the servers present before the command was shown. */
export function knownIds(nodes: Pick<FleetNode, 'id'>[]): ReadonlySet<string> {
	return new Set(nodes.map((n) => n.id));
}

/** Seconds left until `iso`, never negative. */
export function secondsLeft(iso: string, now: number = Date.now()): number {
	return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 1000));
}

/** "14:05", or "1:02:00" past an hour. */
export function clock(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds));
	const h = Math.floor(s / 3600);
	const mm = Math.floor((s % 3600) / 60);
	const ss = String(s % 60).padStart(2, '0');
	return h > 0 ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}
