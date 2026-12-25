// Labels and tones for node health/status and instance state. Tone is never the only signal:
// every badge carries its text and a distinct icon shape (WCAG 1.4.1).
import type {
	FleetNode,
	InstanceState,
	NodeHealth,
	NodeStatus,
	Pool,
	UnschedulableReason
} from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';

/** `idle`: resting on purpose (a sleeping database), not a problem. */
export type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'progress' | 'idle';

export type StatusView = { label: string; tone: Tone };

const HEALTH: Record<NodeHealth, () => StatusView> = {
	healthy: () => ({ label: m.health_healthy(), tone: 'success' }),
	suspect: () => ({ label: m.health_suspect(), tone: 'warning' }),
	down: () => ({ label: m.health_down(), tone: 'danger' }),
	unknown: () => ({ label: m.health_unknown(), tone: 'neutral' })
};

const STATUS: Record<NodeStatus, () => StatusView> = {
	joining: () => ({ label: m.node_status_joining(), tone: 'progress' }),
	ready: () => ({ label: m.node_status_ready(), tone: 'success' }),
	cordoned: () => ({ label: m.node_status_cordoned(), tone: 'warning' }),
	draining: () => ({ label: m.node_status_draining(), tone: 'progress' }),
	removed: () => ({ label: m.node_status_removed(), tone: 'neutral' })
};

const INSTANCE: Record<InstanceState, () => StatusView> = {
	pending: () => ({ label: m.instance_pending(), tone: 'progress' }),
	pulling: () => ({ label: m.instance_pulling(), tone: 'progress' }),
	starting: () => ({ label: m.instance_starting(), tone: 'progress' }),
	running: () => ({ label: m.instance_running(), tone: 'success' }),
	stopping: () => ({ label: m.instance_stopping(), tone: 'progress' }),
	stopped: () => ({ label: m.instance_stopped(), tone: 'neutral' }),
	failed: () => ({ label: m.instance_failed(), tone: 'danger' }),
	lost: () => ({ label: m.instance_lost(), tone: 'danger' }),
	sleeping: () => ({ label: m.instance_sleeping(), tone: 'idle' })
};

export const healthView = (health: NodeHealth): StatusView => HEALTH[health]();
export const statusView = (status: NodeStatus): StatusView => STATUS[status]();
export const instanceView = (state: InstanceState): StatusView =>
	(INSTANCE[state] ?? (() => ({ label: state, tone: 'neutral' as const })))();

/** Pool names are product vocabulary ("db-free"); shown as-is, in monospace. */
export const poolLabel = (pool: Pool): string => pool;

/** `agent_too_old` is in the contract's draft, newer than the generated types. */
type Reason = UnschedulableReason | 'agent_too_old';
const UNSCHEDULABLE: Record<Reason, (input: { pool: string }) => string> = {
	no_nodes_in_pool: m.unschedulable_no_nodes_in_pool,
	no_ready_nodes: m.unschedulable_no_ready_nodes,
	insufficient_memory: m.unschedulable_insufficient_memory,
	insufficient_cpu: m.unschedulable_insufficient_cpu,
	not_enough_nodes_to_spread: m.unschedulable_not_enough_nodes_to_spread,
	agent_too_old: m.unschedulable_agent_too_old
};

/** One actionable sentence for why a workload can't be placed (codes from the scheduler). */
export function unschedulableText(reason: string, pool: Pool): string {
	const text = UNSCHEDULABLE[reason as Reason];
	// A code newer than this dashboard still gets an honest, if generic, line.
	return text ? text({ pool: poolLabel(pool) }) : m.workload_unschedulable();
}

type Removable = Pick<FleetNode, 'status' | 'health' | 'drained'>;

/**
 * Removing is allowed when the node was drained or is down (fleet-protocol.md). Returns why not,
 * in one sentence, or null when it may be removed.
 */
export function removeBlocker(node: Removable): string | null {
	if (node.status === 'removed') return m.node_remove_already();
	if (node.drained || node.health === 'down') return null;
	if (node.status === 'draining') return m.node_remove_wait_drain();
	return m.node_remove_drain_first();
}

/** Drain progress: instances still on the node out of those there when draining started. */
export function drainProgress(remaining: number, initial: number): number {
	if (initial <= 0) return 100;
	return Math.min(100, Math.max(0, Math.round(((initial - remaining) / initial) * 100)));
}

/** Which actions make sense for a node in this state. */
export function nodeActions(node: Pick<FleetNode, 'status'>) {
	return {
		cordon: node.status === 'ready',
		uncordon: node.status === 'cordoned' || node.status === 'draining',
		drain: node.status === 'ready' || node.status === 'cordoned'
	};
}
