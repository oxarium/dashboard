// Admin console (`/v1/admin/projects|accounts|compute`, admin.md): every workspace's projects,
// the console accounts and what runs where. Operators only; anyone else gets 404.
import type { components } from '#lib/api/schema-draft.js';
import { adminMoneyRoutes, seedCustomers } from './admin-money';
import { computeOf } from './compute';
import {
	audit,
	empty,
	fail,
	isOperator,
	json,
	paginate,
	requireOperator,
	str,
	validate,
	type Ctx,
	type Handler
} from './context';
import type { MockAccount, MockDb, MockProject } from './db';

type S = components['schemas'];

/** What the console changed: kept beside the rest of the mock's state. */
type AdminState = { suspended: Record<string, string>; disabled: Record<string, string> };

function state(db: MockDb): AdminState {
	const holder = db as MockDb & { admin_console?: AdminState };
	return (holder.admin_console ??= { suspended: {}, disabled: {} });
}

export const disabledAt = (db: MockDb, accountId: string): string | null =>
	state(db).disabled[accountId] ?? null;

const REASON_MAX = 500;

function reason(ctx: Ctx): string {
	const text = str(ctx.body, 'reason').trim();
	validate([
		['reason', text.length > 0, 'required'],
		['reason', text.length <= REASON_MAX, 'too_long']
	]);
	return text;
}

function confirmed(ctx: Ctx, expected: string): void {
	if (str(ctx.body, 'confirm_name') !== expected) fail(422, 'confirmation_mismatch');
}

/** Case-insensitive `q` over the given texts; true without one. */
function matches(ctx: Ctx, ...texts: string[]): boolean {
	const q = ctx.url.searchParams.get('q')?.trim().toLowerCase();
	return !q || texts.some((t) => t.toLowerCase().includes(q));
}

function flag(ctx: Ctx, name: string): boolean | undefined {
	const value = ctx.url.searchParams.get(name);
	if (value === null) return undefined;
	if (value !== 'true' && value !== 'false')
		fail(422, 'validation_failed', [{ field: name, code: 'invalid_value' }]);
	return value === 'true';
}

// ------------------------------------------------------------------ projects

export function projectView(db: MockDb, p: MockProject): S['AdminProject'] {
	const ws = db.workspaces.find((w) => w.id === p.workspace_id);
	return {
		id: p.id,
		ref: computeOf(db, p).ref,
		name: p.name,
		workspace: { id: p.workspace_id, name: ws?.name ?? '' },
		environments: db.environments.filter((e) => e.project_id === p.id).length,
		services: computeOf(db, p).services.length,
		databases: db.databases.filter((d) => d.project_id === p.id && d.status !== 'deleting').length,
		suspended_at: state(db).suspended[p.id] ?? null,
		created_at: p.created_at
	};
}

function project(ctx: Ctx): MockProject {
	const p = ctx.db.projects.find((x) => x.id === ctx.params.project);
	return p ?? fail(404, 'not_found');
}

// ------------------------------------------------------------------ compute

export function computeRows(
	db: MockDb,
	only?: (row: S['AdminCompute']) => boolean
): S['AdminCompute'][] {
	const appNodes = db.nodes.filter((n) => n.pool === 'compute');
	const rows: S['AdminCompute'][] = [];
	for (const p of db.projects) {
		const ws = db.workspaces.find((w) => w.id === p.workspace_id);
		const compute = computeOf(db, p);
		for (const runtime of compute.runtimes) {
			const env = db.environments.find((e) => e.id === runtime.environment_id);
			rows.push({
				kind: 'service',
				id: runtime.service_id,
				name: runtime.service_name,
				workspace: { id: p.workspace_id, name: ws?.name ?? '' },
				project: { id: p.id, name: p.name, ref: compute.ref },
				environment: env ? { id: env.id, name: env.name } : null,
				size: null,
				cpu_millis: runtime.resources.cpu_millis,
				memory_bytes: runtime.resources.memory_bytes,
				status: runtime.status === 'running' ? 'running' : 'idle',
				instances: runtime.instances.flatMap((instance, i) => {
					const node = appNodes[i % Math.max(appNodes.length, 1)];
					return node
						? [
								{
									id: instance.id,
									state: instance.state,
									node: { id: node.id, hostname: node.hostname, pool: node.pool }
								}
							]
						: [];
				})
			});
		}
	}
	for (const d of db.databases) {
		if (d.status === 'deleting') continue;
		const ws = db.workspaces.find((w) => w.id === d.workspace_id);
		const p = db.projects.find((x) => x.id === d.project_id);
		const env = db.environments.find((e) => e.id === d.environment_id);
		const node = d.instance ? db.nodes.find((n) => n.id === d.instance!.node_id) : undefined;
		rows.push({
			kind: 'database',
			id: d.id,
			name: d.ref,
			workspace: { id: d.workspace_id, name: ws?.name ?? '' },
			project: p ? { id: p.id, name: p.name, ref: computeOf(db, p).ref } : null,
			environment: env ? { id: env.id, name: env.name } : null,
			size: null,
			cpu_millis: d.cpu_millis,
			memory_bytes: d.memory_bytes,
			status: d.status,
			instances:
				d.instance && node
					? [
							{
								id: d.instance.id,
								state: d.instance.state,
								node: { id: node.id, hostname: node.hostname, pool: node.pool }
							}
						]
					: []
		});
	}
	return only ? rows.filter(only) : rows;
}

// ------------------------------------------------------------------ accounts

function accountView(db: MockDb, a: MockAccount): S['AdminAccount'] {
	const seen = db.sessions
		.filter((s) => s.account_id === a.id)
		.map((s) => s.last_seen_at)
		.sort()
		.at(-1);
	return {
		id: a.id,
		email: a.email,
		name: a.name,
		operator: isOperator(db, a.id),
		mfa_enabled: a.mfa_enabled,
		disabled_at: state(db).disabled[a.id] ?? null,
		workspaces: db.memberships.filter((m) => m.account_id === a.id).length,
		last_seen_at: seen ?? null,
		created_at: a.created_at
	};
}

function account(ctx: Ctx): MockAccount {
	const a = ctx.db.accounts.find((x) => x.id === ctx.params.account);
	return a ?? fail(404, 'not_found');
}

const newestFirst = <T extends { created_at: string }>(items: T[]) =>
	[...items].sort((a, b) => b.created_at.localeCompare(a.created_at));

const routes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/admin/projects',
		(ctx) => {
			requireOperator(ctx);
			const suspended = flag(ctx, 'suspended');
			const workspace = ctx.url.searchParams.get('workspace_id');
			const items = newestFirst(ctx.db.projects)
				.map((p) => projectView(ctx.db, p))
				.filter((p) => matches(ctx, p.name, p.ref))
				.filter((p) => !workspace || p.workspace.id === workspace)
				.filter((p) => suspended === undefined || (p.suspended_at !== null) === suspended);
			return json(200, paginate(ctx, items));
		}
	],
	[
		'GET',
		'/v1/admin/projects/:project',
		(ctx) => {
			requireOperator(ctx);
			const p = project(ctx);
			return json(200, {
				...projectView(ctx.db, p),
				environments_list: ctx.db.environments
					.filter((e) => e.project_id === p.id)
					.map((e) => ({ id: e.id, name: e.name, kind: e.kind, suspended_at: null })),
				compute: computeRows(ctx.db, (row) => row.project?.id === p.id)
			} satisfies S['AdminProjectDetail']);
		}
	],
	[
		'POST',
		'/v1/admin/projects/:project/suspend',
		(ctx) => {
			requireOperator(ctx);
			const p = project(ctx);
			const why = reason(ctx);
			confirmed(ctx, computeOf(ctx.db, p).ref);
			if (state(ctx.db).suspended[p.id]) fail(409, 'conflict');
			state(ctx.db).suspended[p.id] = new Date().toISOString();
			audit(
				ctx,
				null,
				'admin.project.suspended',
				{ type: 'project', id: p.id, name: p.name },
				{
					metadata: { workspace_id: p.workspace_id, reason: why }
				}
			);
			return json(200, projectView(ctx.db, p));
		}
	],
	[
		'POST',
		'/v1/admin/projects/:project/resume',
		(ctx) => {
			requireOperator(ctx);
			const p = project(ctx);
			const why = reason(ctx);
			if (!state(ctx.db).suspended[p.id]) fail(409, 'conflict');
			delete state(ctx.db).suspended[p.id];
			audit(
				ctx,
				null,
				'admin.project.resumed',
				{ type: 'project', id: p.id, name: p.name },
				{
					metadata: { workspace_id: p.workspace_id, reason: why }
				}
			);
			return json(200, projectView(ctx.db, p));
		}
	],
	[
		'GET',
		'/v1/admin/compute',
		(ctx) => {
			requireOperator(ctx);
			const kind = ctx.url.searchParams.get('kind');
			if (kind !== null && kind !== 'service' && kind !== 'database')
				fail(422, 'validation_failed', [{ field: 'kind', code: 'invalid_value' }]);
			const workspace = ctx.url.searchParams.get('workspace_id');
			const node = ctx.url.searchParams.get('node_id');
			const items = computeRows(
				ctx.db,
				(row) =>
					(!kind || row.kind === kind) &&
					(!workspace || row.workspace.id === workspace) &&
					(!node || row.instances.some((i) => i.node.id === node)) &&
					matches(
						ctx,
						row.name,
						row.project?.name ?? '',
						row.project?.ref ?? '',
						row.workspace.name
					)
			);
			return json(200, paginate(ctx, items));
		}
	],
	[
		'GET',
		'/v1/admin/accounts',
		(ctx) => {
			requireOperator(ctx);
			const status = ctx.url.searchParams.get('status');
			if (status !== null && status !== 'active' && status !== 'disabled')
				fail(422, 'validation_failed', [{ field: 'status', code: 'invalid_value' }]);
			const operator = flag(ctx, 'operator');
			const items = newestFirst(ctx.db.accounts)
				.map((a) => accountView(ctx.db, a))
				.filter((a) => matches(ctx, a.name, a.email))
				.filter((a) => !status || (a.disabled_at !== null) === (status === 'disabled'))
				.filter((a) => operator === undefined || a.operator === operator);
			return json(200, paginate(ctx, items));
		}
	],
	[
		'GET',
		'/v1/admin/accounts/:account',
		(ctx) => {
			requireOperator(ctx);
			const a = account(ctx);
			return json(200, {
				...accountView(ctx.db, a),
				workspaces_list: ctx.db.memberships
					.filter((m) => m.account_id === a.id)
					.map((m) => ({
						id: m.workspace_id,
						name: ctx.db.workspaces.find((w) => w.id === m.workspace_id)?.name ?? '',
						role: m.role
					})),
				sessions: ctx.db.sessions.filter((s) => s.account_id === a.id).length
			} satisfies S['AdminAccountDetail']);
		}
	],
	[
		'POST',
		'/v1/admin/accounts/:account/disable',
		(ctx) => {
			const me = requireOperator(ctx);
			const a = account(ctx);
			const why = reason(ctx);
			confirmed(ctx, a.email);
			if (a.id === me.id) fail(409, 'conflict');
			if (isOperator(ctx.db, a.id)) fail(409, 'account_is_operator');
			if (state(ctx.db).disabled[a.id]) fail(409, 'conflict');
			state(ctx.db).disabled[a.id] = new Date().toISOString();
			ctx.db.sessions = ctx.db.sessions.filter((s) => s.account_id !== a.id);
			audit(
				ctx,
				null,
				'admin.account.disabled',
				{ type: 'account', id: a.id, name: a.name },
				{
					metadata: { reason: why }
				}
			);
			return json(200, accountView(ctx.db, a));
		}
	],
	[
		'POST',
		'/v1/admin/accounts/:account/enable',
		(ctx) => {
			requireOperator(ctx);
			const a = account(ctx);
			const why = reason(ctx);
			if (!state(ctx.db).disabled[a.id]) fail(409, 'conflict');
			delete state(ctx.db).disabled[a.id];
			audit(
				ctx,
				null,
				'admin.account.enabled',
				{ type: 'account', id: a.id, name: a.name },
				{
					metadata: { reason: why }
				}
			);
			return json(200, accountView(ctx.db, a));
		}
	],
	[
		'POST',
		'/v1/admin/accounts/:account/sign-out',
		(ctx) => {
			const me = requireOperator(ctx);
			const a = account(ctx);
			// Yourself: every session but this one.
			const keep = a.id === me.id ? ctx.db.current_session : null;
			ctx.db.sessions = ctx.db.sessions.filter((s) => s.account_id !== a.id || s.id === keep);
			audit(ctx, null, 'admin.account.signed_out', { type: 'account', id: a.id, name: a.name });
			return empty();
		}
	]
];

/** The customers' workspaces exist for every admin view, not only once Money was opened. */
export const adminConsoleRoutes: [method: string, pattern: string, handler: Handler][] = [
	...routes,
	...adminMoneyRoutes
].map(([method, pattern, handler]) => [
	method,
	pattern,
	(ctx: Ctx) => {
		seedCustomers(ctx.db);
		return handler(ctx);
	}
]);
