import { describe, expect, it } from 'vitest';
import { emptyDb, uuid, type MockDb } from './db';
import { addNode, createJoinToken, newWorkload, nodeHealth, tick } from './fleet';
import { handle } from './handlers';

const spec = {
	image: 'nginx',
	command: null,
	args: null,
	env: {},
	resources: { cpu_millis: 500, memory_bytes: 256 * 1024 * 1024 },
	ports: [],
	sandbox: 'runc' as const,
	identity: null,
	network: 'bridge' as const,
	health: null
};
const system = { type: 'system' as const, id: null, name: 'System' };

/** Advances the simulation in small steps (each tick moves an instance one state). */
function run(db: MockDb, from: number, ms: number) {
	for (let t = from; t <= from + ms; t += 400) tick(db, t);
	return from + ms;
}

describe('mock fleet simulation', () => {
	it('joins a server a few seconds after the join command, then marks it ready', () => {
		const db = emptyDb();
		const t0 = Date.now();
		createJoinToken(db, 'edge', 15, system, t0);
		tick(db, t0 + 1_000);
		expect(db.nodes).toHaveLength(0);
		tick(db, t0 + 3_000);
		expect(db.nodes[0]).toMatchObject({ hostname: 'edge-1', status: 'joining' });
		tick(db, t0 + 5_500);
		expect(db.nodes[0].status).toBe('ready');
		expect(db.audit[0].action).toBe('node.joined');
		expect(db.join_tokens).toHaveLength(0);
	});

	it('places one replica per server and explains what cannot be placed', () => {
		const db = emptyDb();
		const t0 = Date.now();
		addNode(db, 'compute', t0, 'ready');
		addNode(db, 'compute', t0, 'ready');
		const workload = newWorkload(db, { name: 'web', pool: 'compute', replicas: 3, spec }, t0);
		run(db, t0, 3_000);
		const nodes = new Set(db.instances.map((i) => i.node_id));
		expect(db.instances).toHaveLength(2);
		expect(nodes.size).toBe(2);
		expect(db.instances.every((i) => i.state === 'running')).toBe(true);
		expect(workload.unschedulable_reason).toBe('not_enough_nodes_to_spread');
	});

	it('drains make-before-break: the copy elsewhere runs before the old one stops', () => {
		const db = emptyDb();
		let t = Date.now();
		const a = addNode(db, 'compute', t, 'ready');
		newWorkload(db, { name: 'web', pool: 'compute', replicas: 1, spec }, t);
		t = run(db, t, 3_000);
		expect(db.instances[0].node_id).toBe(a.id);
		const b = addNode(db, 'compute', t, 'ready');
		a.status = 'draining';
		tick(db, t);
		// Both exist while the new one starts; the old one still runs.
		expect(db.instances.find((i) => i.node_id === a.id)?.state).toBe('running');
		expect(db.instances.find((i) => i.node_id === b.id)?.state).toBe('pending');
		run(db, t, 4_000);
		expect(db.instances.filter((i) => i.state === 'running').map((i) => i.node_id)).toEqual([b.id]);
		expect(a.drained).toBe(true);
	});

	it('marks silent servers down and replaces their instances', () => {
		const db = emptyDb();
		let t = Date.now();
		const a = addNode(db, 'system', t, 'ready');
		const b = addNode(db, 'system', t, 'ready');
		newWorkload(db, { name: 'cp', pool: 'system', replicas: 1, spec }, t);
		t = run(db, t, 3_000);
		const first = db.instances[0].node_id === a.id ? a : b;
		first.alive = false;
		first.last_report_at = new Date(t - 3 * 60_000).toISOString();
		t = run(db, t, 3_000);
		expect(nodeHealth(first, t)).toBe('down');
		expect(db.instances.find((i) => i.node_id === first.id)?.state).toBe('lost');
		expect(db.instances.some((i) => i.node_id !== first.id && i.state === 'running')).toBe(true);
	});
});

describe('mock API rules (iteration 2)', () => {
	function signedIn(opts: { operator?: boolean; mfa?: boolean; role?: 'owner' | 'developer' }) {
		const db = emptyDb();
		const account = {
			id: uuid(),
			email: 'a@example.com',
			name: 'A',
			password: 'password1234',
			created_at: new Date().toISOString(),
			mfa_enabled: opts.mfa ?? false,
			totp_secret: null,
			totp_pending: null,
			recovery_codes: []
		};
		db.accounts.push(account);
		db.workspaces.push({ id: 'w1', name: 'Acme', slug: 'acme', created_at: account.created_at });
		db.memberships.push({
			workspace_id: 'w1',
			account_id: account.id,
			role: opts.role ?? 'owner',
			joined_at: account.created_at
		});
		if (opts.operator)
			db.operators.push({ account_id: account.id, granted_at: account.created_at });
		db.sessions.push({
			id: 's1',
			account_id: account.id,
			created_at: account.created_at,
			last_seen_at: account.created_at,
			ip: null,
			user_agent: null
		});
		db.current_session = 's1';
		return { db, account };
	}
	const call = (db: MockDb, method: string, path: string, body?: unknown) => {
		const url = new URL(`http://mock.test${path}`);
		const req = new Request(url, {
			method,
			headers: body ? { 'content-type': 'application/json' } : {},
			body: body ? JSON.stringify(body) : undefined
		});
		return handle(db, req, url);
	};

	it('requires two-step verification before changes, but not for reads or /v1/me', async () => {
		const { db } = signedIn({ role: 'owner' });
		const me = (await (await call(db, 'GET', '/v1/me')).json()) as {
			account: { mfa_required: boolean };
		};
		expect(me.account.mfa_required).toBe(true);
		const create = await call(db, 'POST', '/v1/workspaces/w1/projects', { name: 'X' });
		expect(create.status).toBe(403);
		expect(((await create.json()) as { code: string }).code).toBe('mfa_setup_required');
		expect((await call(db, 'GET', '/v1/workspaces/w1')).status).toBe(200);
		expect((await call(db, 'PATCH', '/v1/me', { name: 'B' })).status).toBe(200);
	});

	it('does not require it from developers', async () => {
		const { db } = signedIn({ role: 'developer' });
		expect((await call(db, 'POST', '/v1/workspaces/w1/projects', { name: 'X' })).status).toBe(201);
	});

	it('hides the fleet from non-operators and keeps the last operator', async () => {
		const plain = signedIn({ role: 'owner', mfa: true });
		expect((await call(plain.db, 'GET', '/v1/admin/overview')).status).toBe(404);
		const op = signedIn({ role: 'owner', mfa: true, operator: true });
		expect((await call(op.db, 'GET', '/v1/admin/overview')).status).toBe(200);
		const revoke = await call(op.db, 'DELETE', `/v1/admin/operators/${op.account.id}`);
		expect(revoke.status).toBe(409);
		expect(((await revoke.json()) as { code: string }).code).toBe('last_operator');
	});

	it('lets an account that still needs two-step verification accept an invitation', async () => {
		const { db, account } = signedIn({ role: 'owner' });
		db.workspaces.push({ id: 'w2', name: 'Beta', slug: 'beta', created_at: account.created_at });
		db.invitations.push({
			id: 'i1',
			workspace_id: 'w2',
			email: account.email,
			role: 'admin',
			token: 'inv-token',
			invited_by: { type: 'account', id: account.id, name: account.name },
			expires_at: new Date(Date.now() + 60_000).toISOString(),
			created_at: account.created_at
		});
		expect((await call(db, 'POST', '/v1/invitations/inv-token/accept', {})).status).toBe(200);
		expect(db.memberships.some((m) => m.workspace_id === 'w2')).toBe(true);
		// Everything else still waits for the setup.
		expect((await call(db, 'POST', '/v1/workspaces/w2/projects', { name: 'X' })).status).toBe(403);
	});

	it('answers node transitions that no longer fit with 409 conflict', async () => {
		const { db } = signedIn({ role: 'owner', mfa: true, operator: true });
		const node = addNode(db, 'compute', Date.now(), 'ready');
		node.status = 'removed';
		const res = await call(db, 'POST', `/v1/admin/nodes/${node.id}/drain`);
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe('conflict');
	});

	it('reports unknown health and reason codes in the overview', async () => {
		const { db } = signedIn({ role: 'owner', mfa: true, operator: true });
		addNode(db, 'edge', Date.now(), 'ready');
		newWorkload(db, { name: 'ingress', pool: 'edge', replicas: 2, spec }, Date.now());
		const overview = (await (await call(db, 'GET', '/v1/admin/overview')).json()) as {
			nodes: Record<string, number>;
			workloads: { unschedulable: number };
		};
		expect(Object.keys(overview.nodes).sort()).toEqual(
			['down', 'healthy', 'suspect', 'total', 'unknown'].sort()
		);
		expect(overview.workloads.unschedulable).toBe(1);
		const list = (await (await call(db, 'GET', '/v1/admin/workloads')).json()) as {
			data: { status: { unschedulable_reason: string | null } }[];
		};
		expect(list.data[0].status.unschedulable_reason).toBe('not_enough_nodes_to_spread');
	});

	it('removes a drained server confirmed with a long hostname', async () => {
		const { db } = signedIn({ role: 'owner', mfa: true, operator: true });
		const node = addNode(db, 'compute', Date.now(), 'ready');
		node.hostname = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}`;
		expect(node.hostname).toHaveLength(253);
		node.status = 'draining';
		node.drained = true;
		const res = await call(db, 'DELETE', `/v1/admin/nodes/${node.id}`, {
			confirm_name: node.hostname
		});
		expect(res.status).toBe(204);
	});

	it('refuses to remove a server that is neither drained nor down', async () => {
		const { db } = signedIn({ role: 'owner', mfa: true, operator: true });
		const node = addNode(db, 'compute', Date.now(), 'ready');
		const res = await call(db, 'DELETE', `/v1/admin/nodes/${node.id}`, {
			confirm_name: node.hostname
		});
		expect(((await res.json()) as { code: string }).code).toBe('node_not_drained');
	});
});
