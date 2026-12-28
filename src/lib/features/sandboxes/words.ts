// What the screens say about a sandbox (contract sandboxes.md, "Model").
import type { Role } from '#lib/api/types.js';
import { hasRole } from '#lib/api/types.js';
import type { StatusView } from '#lib/features/fleet/status.js';
import { m } from '#lib/paraglide/messages.js';
import type { Sandbox, SandboxEnd } from './api';

export const MIB = 1024 * 1024;

/** An image as people write it: without Docker's own registry, and without the digest. */
export const imageName = (image: string): string =>
	image.replace(/^docker\.io\/(library\/)?/, '').replace(/@sha256:[0-9a-f]+$/, '');

const END: Record<SandboxEnd, () => StatusView> = {
	ended: () => ({ label: m.sandbox_end_ended(), tone: 'neutral' }),
	time_over: () => ({ label: m.sandbox_end_time_over(), tone: 'neutral' }),
	out_of_memory: () => ({ label: m.sandbox_end_out_of_memory(), tone: 'danger' }),
	too_many_processes: () => ({ label: m.sandbox_end_too_many_processes(), tone: 'danger' }),
	failed: () => ({ label: m.sandbox_end_failed(), tone: 'danger' }),
	server_restarted: () => ({ label: m.sandbox_end_server_restarted(), tone: 'warning' }),
	switched_off: () => ({ label: m.sandbox_end_switched_off(), tone: 'neutral' })
};
/** How it is, and once it is over, why. */
export const sandboxView = ({ state, end }: Pick<Sandbox, 'state' | 'end'>): StatusView =>
	state === 'starting'
		? { label: m.compute_status_starting(), tone: 'progress' }
		: state === 'running'
			? { label: m.compute_status_running(), tone: 'success' }
			: (END[end ?? 'ended'] ?? END.ended)();

/** How long one may live, in seconds. */
export const TIMES = [900, 3600, 4 * 3600, 24 * 3600] as const;
/** All extensions together. */
const LONGEST_S = 24 * 3600;

/**
 * What can still be added: only what ends later than now is. The last one goes as far as a sandbox
 * may live at all, a day after its start.
 */
export function moreTimes(
	{ state, started_at, ends_at }: Pick<Sandbox, 'state' | 'started_at' | 'ends_at'>,
	now = Date.now()
): { seconds: number; longest: boolean }[] {
	if (state !== 'running' || !started_at || !ends_at) return [];
	const last = Date.parse(started_at) + LONGEST_S * 1000;
	const offered: { seconds: number; longest: boolean }[] = [];
	for (const seconds of TIMES) {
		const until = now + seconds * 1000;
		// A minute more is no more.
		if (Math.min(until, last) > Date.parse(ends_at) + 60_000)
			offered.push({ seconds, longest: until >= last });
		if (until >= last) break;
	}
	return offered;
}

/** Who may go into one, give it more time and end it: whoever made it, and in production admins. */
export const mayEnter = (
	sandbox: Pick<Sandbox, 'created_by'>,
	{
		accountId,
		role,
		production
	}: { accountId: string; role: Role | undefined; production: boolean }
): boolean =>
	hasRole(role, 'developer') &&
	(!production ||
		hasRole(role, 'admin') ||
		(sandbox.created_by.type === 'account' && sandbox.created_by.id === accountId));

/** `user: 42`, in the order of their names. */
export const labelsOf = ({ labels }: Pick<Sandbox, 'labels'>): string[] =>
	Object.entries(labels)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([name, value]) => (value ? `${name}: ${value}` : name));
