// Fleet simulation for the development mock (iteration 2): servers that join a few seconds after
// a join command is created, heartbeats and health, a small scheduler (fit, overcommit, one
// replica per server, make-before-break for drains and spec changes) and instance lifecycles.
// Time based and lazy: `tick()` runs before every mock request, so polling drives it.
// Behaviour follows contract/fleet-protocol.md closely enough to build the UI, nothing more.
import type {
	Actor,
	Capacity,
	ContainerSpec,
	InstanceState,
	NodeHealth,
	Pool,
	UnschedulableReason
} from '#lib/api/types.js';
import {
	randomToken,
	uuid,
	type MockDatabase,
	type MockDb,
	type MockDbInstance,
	type MockInstance,
	type MockJoinToken,
	type MockNode,
	type MockWorkload
} from './db';

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;
const iso = (ms: number) => new Date(ms).toISOString();

/** Seconds a simulated server takes to run the join command after it was created. */
export const JOIN_DELAY_MS = 3_000;

/** Memory overcommit per pool (fleet-protocol.md): the free database pool packs 4x. */
const OVERCOMMIT: Partial<Record<Pool, number>> = { 'db-free': 4 };

const SIZES: Record<Pool, Capacity> = {
	system: { cpu_millis: 4_000, memory_bytes: 8 * GIB, disk_bytes: 80 * GIB },
	edge: { cpu_millis: 2_000, memory_bytes: 4 * GIB, disk_bytes: 40 * GIB },
	compute: { cpu_millis: 8_000, memory_bytes: 32 * GIB, disk_bytes: 200 * GIB },
	'db-free': { cpu_millis: 4_000, memory_bytes: 16 * GIB, disk_bytes: 400 * GIB },
	'db-paid': { cpu_millis: 8_000, memory_bytes: 64 * GIB, disk_bytes: 800 * GIB },
	builder: { cpu_millis: 16_000, memory_bytes: 32 * GIB, disk_bytes: 500 * GIB }
};

const ACTIVE: InstanceState[] = ['pending', 'pulling', 'starting', 'running'];
export const isActive = (i: MockInstance) => ACTIVE.includes(i.state);

// ------------------------------------------------------------------ health and usage

export function nodeHealth(node: MockNode, now = Date.now()): NodeHealth {
	if (node.status === 'removed' || !node.last_report_at) return 'unknown';
	const age = now - Date.parse(node.last_report_at);
	if (age < 30_000) return 'healthy';
	if (age < 120_000) return 'suspect';
	return 'down';
}

function requests(spec: ContainerSpec) {
	return { cpu: spec.resources.cpu_millis, memory: spec.resources.memory_bytes };
}

/**
 * Database instances (iteration 3) placed on a node, including a replacement being built during a
 * restore or move. A sleeping instance keeps its place (and its reservation).
 */
export function databaseInstancesOn(
	db: MockDb,
	nodeId: string
): { database: MockDatabase; instance: MockDbInstance }[] {
	const found: { database: MockDatabase; instance: MockDbInstance }[] = [];
	for (const database of db.databases) {
		for (const instance of [database.instance, database.next]) {
			if (instance && instance.node_id === nodeId && instance.state !== 'lost')
				found.push({ database, instance });
		}
	}
	return found;
}

export function allocatedOn(db: MockDb, nodeId: string): Capacity {
	const total: Capacity = { cpu_millis: 0, memory_bytes: 0, disk_bytes: 0 };
	for (const instance of db.instances) {
		if (instance.node_id !== nodeId || !isActive(instance)) continue;
		const workload = db.workloads.find((w) => w.id === instance.workload_id);
		if (!workload) continue;
		const r = requests(workload.spec);
		total.cpu_millis += r.cpu;
		total.memory_bytes += r.memory;
	}
	for (const { database } of databaseInstancesOn(db, nodeId)) {
		total.cpu_millis += database.cpu_millis;
		total.memory_bytes += database.memory_bytes;
	}
	return total;
}

/** Instances on a node: workload instances that are active plus database instances. */
function instanceCount(db: MockDb, nodeId: string): number {
	return (
		db.instances.filter((i) => i.node_id === nodeId && isActive(i)).length +
		databaseInstancesOn(db, nodeId).length
	);
}

function seed(text: string): number {
	let h = 0;
	for (const char of text) h = (h * 31 + char.charCodeAt(0)) >>> 0;
	return h;
}

// ------------------------------------------------------------------ views (contract shapes)

export function nodeView(db: MockDb, node: MockNode, now = Date.now()) {
	const health = nodeHealth(node, now);
	const allocated = allocatedOn(db, node.id);
	const s = seed(node.id);
	const reporting = health === 'healthy' || health === 'suspect';
	return {
		id: node.id,
		hostname: node.hostname,
		pool: node.pool,
		status: node.status,
		health,
		drained: node.drained,
		labels: node.labels,
		capacity: node.capacity,
		allocated,
		usage: reporting
			? {
					cpu_millis_used: Math.round(allocated.cpu_millis * 0.35 + 60 + (s % 90)),
					memory_bytes_used: Math.round(allocated.memory_bytes * 0.7 + 420 * MIB),
					disk_bytes_used: Math.round(node.capacity.disk_bytes * (0.12 + (s % 30) / 100)),
					load1: Math.round(((allocated.cpu_millis * 0.35) / 1000 + (s % 40) / 100) * 100) / 100
				}
			: null,
		advertise_address: node.advertise_address,
		overlay_address: node.overlay_address,
		instance_subnet: node.instance_subnet,
		agent_version: node.agent_version,
		arch: node.arch,
		instances_count: instanceCount(db, node.id),
		last_report_at: node.last_report_at,
		joined_at: node.joined_at
	};
}

export function instanceView(db: MockDb, instance: MockInstance) {
	const workload = db.workloads.find((w) => w.id === instance.workload_id);
	const node = db.nodes.find((n) => n.id === instance.node_id);
	return {
		id: instance.id,
		kind: 'container' as const,
		workload_id: instance.workload_id,
		workload_name: workload?.name ?? '',
		node_id: instance.node_id,
		node_hostname: node?.hostname ?? '',
		generation: instance.generation,
		state: instance.state,
		healthy: instance.state === 'running' ? true : null,
		address: instance.address,
		restarts: instance.restarts,
		started_at: instance.started_at,
		message: instance.message
	};
}

/** Instances worth listing: active ones plus recent stops and losses. */
export function visibleInstances(db: MockDb, filter: (i: MockInstance) => boolean) {
	return db.instances
		.filter(filter)
		.sort((a, b) => a.since - b.since)
		.map((i) => instanceView(db, i));
}

export function workloadView(db: MockDb, workload: MockWorkload) {
	const mine = db.instances.filter((i) => i.workload_id === workload.id && isActive(i));
	const current = mine.filter((i) => !retiring(db, workload, i));
	return {
		id: workload.id,
		name: workload.name,
		pool: workload.pool,
		replicas: workload.replicas,
		generation: workload.generation,
		spec: workload.spec,
		status: {
			placed: current.length,
			running: current.filter((i) => i.state === 'running').length,
			unschedulable_reason: workload.unschedulable_reason
		},
		created_at: workload.created_at,
		updated_at: workload.updated_at
	};
}

export function overviewView(db: MockDb, now = Date.now()) {
	const live = db.nodes.filter((n) => n.status !== 'removed');
	const health = live.map((n) => nodeHealth(n, now));
	const pools = new Map<Pool, ReturnType<typeof emptyPool>>();
	function emptyPool(pool: Pool) {
		return {
			pool,
			nodes: 0,
			capacity: { cpu_millis: 0, memory_bytes: 0, disk_bytes: 0 },
			allocated: { cpu_millis: 0, memory_bytes: 0, disk_bytes: 0 },
			instances: 0
		};
	}
	for (const node of live) {
		const entry = pools.get(node.pool) ?? emptyPool(node.pool);
		const allocated = allocatedOn(db, node.id);
		entry.nodes += 1;
		entry.capacity.cpu_millis += node.capacity.cpu_millis;
		entry.capacity.memory_bytes += node.capacity.memory_bytes;
		entry.capacity.disk_bytes += node.capacity.disk_bytes;
		entry.allocated.cpu_millis += allocated.cpu_millis;
		entry.allocated.memory_bytes += allocated.memory_bytes;
		entry.instances += instanceCount(db, node.id);
		pools.set(node.pool, entry);
	}
	const order: Pool[] = ['system', 'edge', 'compute', 'db-free', 'db-paid', 'builder'];
	return {
		nodes: {
			total: live.length,
			healthy: health.filter((h) => h === 'healthy').length,
			suspect: health.filter((h) => h === 'suspect').length,
			down: health.filter((h) => h === 'down').length,
			unknown: health.filter((h) => h === 'unknown').length
		},
		pools: order.flatMap((p) => (pools.has(p) ? [pools.get(p)!] : [])),
		workloads: {
			total: db.workloads.length,
			unschedulable: db.workloads.filter((w) => w.unschedulable_reason).length
		}
	};
}

// ------------------------------------------------------------------ nodes and join tokens

export function createJoinToken(
	db: MockDb,
	pool: Pool,
	minutes: number,
	actor: Actor,
	now = Date.now()
) {
	const secret = `oxj_${randomToken(24)}`;
	// A server "runs the command" a few seconds later, unless switched off for manual testing.
	const autoJoin =
		typeof sessionStorage === 'undefined' ||
		sessionStorage.getItem('oxarium-mock-autojoin') !== '0';
	const token: MockJoinToken = {
		id: uuid(now),
		pool,
		secret,
		expires_at: iso(now + minutes * 60_000),
		created_by: actor,
		created_at: iso(now),
		used: false,
		join_at: autoJoin ? now + JOIN_DELAY_MS : null
	};
	db.join_tokens.push(token);
	const pin = Array.from({ length: 64 }, (_, i) => '0123456789abcdef'[seed(secret + i) % 16]).join(
		''
	);
	const host = typeof location === 'undefined' ? 'oxarium.example.com' : location.hostname;
	return {
		token,
		command: `oxarium-node join --server https://${host}:8443 --token ${secret} --ca-pin sha256:${pin}`
	};
}

export function addNode(
	db: MockDb,
	pool: Pool,
	now = Date.now(),
	status: MockNode['status'] = 'joining'
) {
	const index = db.nodes.length + 1;
	let n = db.nodes.filter((x) => x.pool === pool).length + 1;
	while (db.nodes.some((x) => x.hostname === `${pool}-${n}`)) n++;
	const node: MockNode = {
		id: uuid(now),
		hostname: `${pool}-${n}`,
		pool,
		status,
		drained: false,
		labels: { zone: index % 2 ? 'jkt-1' : 'jkt-2', 'oxarium.dev/pool': pool },
		capacity: SIZES[pool],
		overlay_address: `10.100.0.${index + 10}`,
		instance_subnet: `10.200.${index}.0/24`,
		advertise_address: pool === 'edge' ? `203.0.113.${index + 10}` : null,
		agent_version: '0.2.0',
		arch: pool === 'builder' ? 'arm64' : 'amd64',
		joined_at: iso(now),
		last_report_at: iso(now),
		alive: true
	};
	db.nodes.push(node);
	return node;
}

// ------------------------------------------------------------------ scheduler

/** Being replaced: on a draining server, or built from an older spec. */
function retiring(db: MockDb, workload: MockWorkload, instance: MockInstance): boolean {
	if (instance.generation < workload.generation) return true;
	return db.nodes.find((n) => n.id === instance.node_id)?.status === 'draining';
}

/** Whether `cpu` millicores and `memory` bytes still fit on the node (pool overcommit applied). */
export function fitsOn(db: MockDb, node: MockNode, cpu: number, memory: number): boolean {
	const used = allocatedOn(db, node.id);
	const limit = node.capacity.memory_bytes * (OVERCOMMIT[node.pool] ?? 1);
	return used.cpu_millis + cpu <= node.capacity.cpu_millis && used.memory_bytes + memory <= limit;
}

/** Memory still free on `node`, as `fitsOn` counts it (`does_not_fit`'s `free`). */
export function freeMemoryOn(db: MockDb, node: MockNode): number {
	const limit = node.capacity.memory_bytes * (OVERCOMMIT[node.pool] ?? 1);
	return Math.max(0, limit - allocatedOn(db, node.id).memory_bytes);
}

function fits(db: MockDb, node: MockNode, spec: ContainerSpec): boolean {
	const r = requests(spec);
	return fitsOn(db, node, r.cpu, r.memory);
}

function pickNode(db: MockDb, workload: MockWorkload, now: number): MockNode | null {
	const mine = db.instances.filter((i) => i.workload_id === workload.id && isActive(i));
	const hosting = new Set(mine.filter((i) => !retiring(db, workload, i)).map((i) => i.node_id));
	const holdingOld = new Set(mine.filter((i) => retiring(db, workload, i)).map((i) => i.node_id));
	const candidates = db.nodes.filter(
		(n) =>
			n.pool === workload.pool &&
			n.status === 'ready' &&
			nodeHealth(n, now) === 'healthy' &&
			!hosting.has(n.id) &&
			fits(db, n, workload.spec)
	);
	const ratio = (n: MockNode) => allocatedOn(db, n.id).memory_bytes / n.capacity.memory_bytes;
	const byLoad = (a: MockNode, b: MockNode) =>
		ratio(a) - ratio(b) || a.hostname.localeCompare(b.hostname);
	// One replica per server; a server still running an old copy is the last resort.
	return (
		candidates.filter((n) => !holdingOld.has(n.id)).sort(byLoad)[0] ??
		candidates.sort(byLoad)[0] ??
		null
	);
}

/** Why a replica could not be placed, as the contract's code. */
function explain(db: MockDb, workload: MockWorkload, now: number): UnschedulableReason {
	const pool = workload.pool;
	const inPool = db.nodes.filter((n) => n.pool === pool && n.status !== 'removed');
	if (inPool.length === 0) return 'no_nodes_in_pool';
	const ready = inPool.filter((n) => n.status === 'ready' && nodeHealth(n, now) === 'healthy');
	if (ready.length === 0) return 'no_ready_nodes';
	if (ready.length < workload.replicas) return 'not_enough_nodes_to_spread';
	const r = requests(workload.spec);
	const memoryShort = ready.some((node) => {
		const free =
			node.capacity.memory_bytes * (OVERCOMMIT[node.pool] ?? 1) -
			allocatedOn(db, node.id).memory_bytes;
		return free < r.memory;
	});
	return memoryShort ? 'insufficient_memory' : 'insufficient_cpu';
}

function place(db: MockDb, workload: MockWorkload, node: MockNode, now: number): MockInstance {
	const instance: MockInstance = {
		id: uuid(now),
		workload_id: workload.id,
		node_id: node.id,
		generation: workload.generation,
		state: 'pending',
		since: now,
		address: freeAddress(db, node),
		restarts: 0,
		started_at: null,
		message: null
	};
	db.instances.push(instance);
	return instance;
}

/** The next unused address in the node's instance subnet (workload and database instances). */
export function freeAddress(db: MockDb, node: MockNode): string {
	const base = node.instance_subnet.replace(/\.0\/24$/, '');
	const used = new Set([
		...db.instances.filter((i) => i.node_id === node.id).map((i) => i.address),
		...databaseInstancesOn(db, node.id).map(({ instance }) => instance.address)
	]);
	let host = 2;
	while (used.has(`${base}.${host}`)) host++;
	return `${base}.${host}`;
}

function stop(instance: MockInstance, now: number): void {
	instance.state = 'stopping';
	instance.since = now;
}

function schedule(db: MockDb, workload: MockWorkload, now: number): void {
	const mine = () => db.instances.filter((i) => i.workload_id === workload.id && isActive(i));
	const current = () => mine().filter((i) => !retiring(db, workload, i));
	const old = () => mine().filter((i) => retiring(db, workload, i));

	// Too many: stop the newest extra copies.
	const extra = current().length - workload.replicas;
	if (extra > 0)
		current()
			.sort((a, b) => b.since - a.since)
			.slice(0, extra)
			.forEach((i) => stop(i, now));

	// Too few: place, one at a time while a spec change rolls (make-before-break).
	let missing = workload.replicas - current().length;
	const rolling = old().some((i) => i.generation < workload.generation);
	if (rolling) missing = current().some((i) => i.state !== 'running') ? 0 : Math.min(missing, 1);
	let reason: UnschedulableReason | null = null;
	for (let k = 0; k < missing; k++) {
		const node = pickNode(db, workload, now);
		if (!node) {
			reason = explain(db, workload, now);
			break;
		}
		place(db, workload, node, now);
	}
	workload.unschedulable_reason = reason;

	// Old copies stop once enough new ones run.
	const running = current().filter((i) => i.state === 'running').length;
	let surplus = running + old().length - workload.replicas;
	for (const instance of old().sort((a, b) => a.since - b.since)) {
		if (surplus <= 0 || running === 0) break;
		stop(instance, now);
		surplus--;
	}
}

// ------------------------------------------------------------------ the clock

const STEP: Partial<Record<InstanceState, [after: number, next: InstanceState]>> = {
	pending: [500, 'pulling'],
	pulling: [1_000, 'starting'],
	starting: [800, 'running'],
	stopping: [800, 'stopped']
};

export function tick(db: MockDb, now = Date.now()): void {
	if (db.nodes.length === 0 && db.join_tokens.length === 0 && db.workloads.length === 0) return;

	// A server ran a join command.
	for (const token of db.join_tokens) {
		if (token.used || token.join_at === null || token.join_at > now) continue;
		if (Date.parse(token.expires_at) < token.join_at) continue;
		token.used = true;
		const node = addNode(db, token.pool, token.join_at);
		db.audit.unshift({
			id: uuid(now),
			workspace_id: null,
			occurred_at: iso(token.join_at),
			actor: { type: 'system', id: null, name: 'System' },
			action: 'node.joined',
			resource: { type: 'node', id: node.id, name: node.hostname },
			project_id: null,
			ip: null,
			metadata: { pool: node.pool }
		});
	}
	db.join_tokens = db.join_tokens.filter((t) => !t.used && Date.parse(t.expires_at) + 60_000 > now);

	// Heartbeats; joining servers are ready after their first reports.
	for (const node of db.nodes) {
		if (node.status === 'removed' || !node.alive) continue;
		node.last_report_at = iso(now);
		if (node.status === 'joining' && now - Date.parse(node.joined_at) >= 2_000)
			node.status = 'ready';
	}

	// Instances on silent or removed servers are lost and get replaced elsewhere.
	for (const instance of db.instances) {
		const node = db.nodes.find((n) => n.id === instance.node_id);
		const gone = !node || node.status === 'removed' || nodeHealth(node, now) === 'down';
		if (gone && (isActive(instance) || instance.state === 'stopping')) {
			instance.state = 'lost';
			instance.since = now;
			instance.message = 'The server stopped reporting.';
		}
	}

	// Lifecycle: as many steps as the time since the last request allows.
	for (const instance of db.instances) {
		for (let step = STEP[instance.state]; step && now - instance.since >= step[0];) {
			instance.since += step[0];
			instance.state = step[1];
			if (step[1] === 'running') instance.started_at = iso(instance.since);
			step = STEP[instance.state];
		}
	}
	// Forget stopped copies after a moment and lost ones after a minute.
	db.instances = db.instances.filter(
		(i) =>
			db.workloads.some((w) => w.id === i.workload_id) &&
			!(i.state === 'stopped' && now - i.since > 5_000) &&
			!(i.state === 'lost' && now - i.since > 60_000)
	);

	for (const workload of db.workloads) schedule(db, workload, now);

	for (const node of db.nodes) {
		if (node.status !== 'draining') continue;
		node.drained =
			!db.instances.some((i) => i.node_id === node.id && (isActive(i) || i.state === 'stopping')) &&
			databaseInstancesOn(db, node.id).length === 0;
	}
}

/** Puts every instance straight into `running` (demo data that has been up for a while). */
export function settle(db: MockDb, now = Date.now()): void {
	for (let round = 0; round < 4; round++) {
		tick(db, now);
		for (const instance of db.instances) {
			if (!isActive(instance)) continue;
			instance.state = 'running';
			instance.since = now - 3 * 24 * 3600_000;
			instance.started_at = iso(instance.since);
		}
	}
}

export function newWorkload(
	db: MockDb,
	input: { name: string; pool: Pool; replicas: number; spec: ContainerSpec },
	now = Date.now()
): MockWorkload {
	const workload: MockWorkload = {
		id: uuid(now),
		name: input.name,
		pool: input.pool,
		replicas: input.replicas,
		generation: 1,
		spec: input.spec,
		unschedulable_reason: null,
		created_at: iso(now),
		updated_at: iso(now)
	};
	db.workloads.push(workload);
	return workload;
}

/** Simulation switch for development and e2e: a server goes silent, flaky or comes back. */
export function setNodeState(
	db: MockDb,
	hostname: string,
	state: 'down' | 'suspect' | 'up'
): boolean {
	const node = db.nodes.find((n) => n.hostname === hostname && n.status !== 'removed');
	if (!node) return false;
	const now = Date.now();
	node.alive = state === 'up';
	node.last_report_at = iso(
		state === 'down' ? now - 3 * 60_000 : state === 'suspect' ? now - 45_000 : now
	);
	return true;
}
