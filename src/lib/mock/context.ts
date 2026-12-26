// Shared pieces of the mock API (development only): the request context, problem responses,
// validation, and the authorization and lookup helpers that every group of routes uses.
import type { Actor, Role, TokenScope } from '#lib/api/types.js';
import type { AppFinding } from '#lib/features/apps/api.js';
import { hasRole } from '#lib/api/types.js';
import {
	slugify,
	uuid,
	type MockAccount,
	type MockApproval,
	type MockDb,
	type MockToken
} from './db';

export type Principal =
	| { kind: 'account'; account: MockAccount; sessionId: string }
	| { kind: 'token'; token: MockToken };

export type Ctx = {
	db: MockDb;
	req: Request;
	url: URL;
	params: Record<string, string>;
	body: Record<string, unknown>;
	principal: Principal | null;
};

export type Handler = (ctx: Ctx) => Response | Promise<Response>;

export const DAY = 24 * 3600 * 1000;
export const now = () => new Date().toISOString();

// ------------------------------------------------------------------ responses

export class Problem extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		readonly errors?: {
			field: string;
			code: string;
			limit?: number | null;
			resource?: string;
		}[],
		/** Extra members, e.g. for query_failed: the Postgres message as `detail`, sqlstate, position. */
		readonly extra?: {
			detail?: string;
			sqlstate?: string;
			position?: number;
			/** What stands in the way of a compose file (./apps). */
			findings?: AppFinding[];
		},
		/** Response headers beyond the usual, e.g. `retry-after` of a 429. */
		readonly headers?: Record<string, string>
	) {
		super(code);
	}
}

export function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', 'x-request-id': uuid() }
	});
}

export function empty(): Response {
	return new Response(null, { status: 204, headers: { 'x-request-id': uuid() } });
}

export function problemResponse(problem: Problem): Response {
	const requestId = uuid();
	return new Response(
		JSON.stringify({
			type: 'about:blank',
			title: problem.code.replace(/_/g, ' '),
			status: problem.status,
			code: problem.code,
			detail: `Mock: ${problem.code}`,
			...(problem.errors ? { errors: problem.errors } : {}),
			...(problem.extra ?? {}),
			request_id: requestId
		}),
		{
			status: problem.status,
			headers: {
				'content-type': 'application/problem+json',
				'x-request-id': requestId,
				...(problem.headers ?? {})
			}
		}
	);
}

export const fail = (
	status: number,
	code: string,
	errors?: { field: string; code: string; limit?: number | null }[]
): never => {
	throw new Problem(status, code, errors);
};

// ------------------------------------------------------------------ validation helpers

export function str(body: Record<string, unknown>, field: string): string {
	const value = body[field];
	return typeof value === 'string' ? value : '';
}

/**
 * `422 does_not_fit` on one field, as the backend says it: `limit`, the largest value of the
 * field that fits now, and the size asked for in the (English) detail.
 */
export function noRoom(field: string, moreBytes: number, limit: number, what: string): never {
	const mib = Math.ceil(moreBytes / 2 ** 20);
	const item = { field, code: 'does_not_fit', resource: 'memory', limit };
	throw new Problem(422, 'validation_failed', [item], {
		detail: `This server has no room for ${mib} MiB more for this ${what}.`
	});
}

export function validate(rules: [field: string, ok: boolean, code: string][]): void {
	const errors = rules.filter(([, ok]) => !ok).map(([field, , code]) => ({ field, code }));
	if (errors.length) fail(422, 'validation_failed', errors);
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function nameRules(field: string, value: string, max: number): [string, boolean, string][] {
	return [
		[field, value.trim().length > 0, 'required'],
		[field, value.length <= max, 'too_long']
	];
}

// ------------------------------------------------------------------ auth helpers

export function requireAccount(ctx: Ctx): MockAccount {
	if (!ctx.principal) fail(401, 'unauthenticated');
	if (ctx.principal!.kind !== 'account') fail(403, 'forbidden');
	return (ctx.principal as { account: MockAccount }).account;
}

export function actorOf(principal: Principal): Actor {
	return principal.kind === 'account'
		? { type: 'account', id: principal.account.id, name: principal.account.name }
		: { type: 'token', id: principal.token.id, name: principal.token.name };
}

/** Role of the caller in a workspace; tokens get a role from their scopes. */
export function roleIn(ctx: Ctx, workspaceId: string): Role {
	const p = ctx.principal;
	if (!p) return fail(401, 'unauthenticated');
	if (p.kind === 'token') {
		if (p.token.workspace_id !== workspaceId) fail(404, 'not_found');
		return p.token.scopes.some((s) => s.endsWith(':write')) ? 'developer' : 'viewer';
	}
	const membership = ctx.db.memberships.find(
		(m) => m.workspace_id === workspaceId && m.account_id === p.account.id
	);
	if (!membership) fail(404, 'not_found');
	return membership!.role;
}

export function requireRole(ctx: Ctx, workspaceId: string, min: Role): Role {
	const role = roleIn(ctx, workspaceId);
	if (!hasRole(role, min)) fail(403, 'forbidden');
	return role;
}

export function requireScope(ctx: Ctx, scope: TokenScope, projectId?: string): void {
	const p = ctx.principal;
	if (p?.kind !== 'token') return;
	if (!p.token.scopes.includes(scope)) fail(403, 'forbidden');
	if (projectId && p.token.project_id && p.token.project_id !== projectId) fail(404, 'not_found');
}

/** A header the caller describes itself with: trimmed, control characters stripped, cut to `max`. */
function said(ctx: Ctx, header: string, max: number): string | null {
	// eslint-disable-next-line no-control-regex -- stripping control characters is the point
	const raw = (ctx.req.headers.get(header) ?? '').replace(/[\u0000-\u001f\u007f]/g, '');
	return raw.trim().slice(0, max) || null;
}

/** X-Change-Reason (AG-05): trimmed, control characters stripped, at most 500 characters. */
export function changeReason(ctx: Ctx): string | null {
	return said(ctx, 'x-change-reason', 500);
}

export function audit(
	ctx: Ctx,
	workspaceId: string | null,
	action: string,
	resource: { type: string; id: string | null; name: string } | null,
	extra: { project_id?: string | null; metadata?: Record<string, unknown>; actor?: Actor } = {}
): void {
	ctx.db.audit.unshift({
		id: uuid(),
		workspace_id: workspaceId,
		occurred_at: now(),
		actor:
			extra.actor ??
			(ctx.principal ? actorOf(ctx.principal) : { type: 'system', id: null, name: 'System' }),
		action,
		resource,
		project_id: extra.project_id ?? null,
		ip: '127.0.0.1',
		metadata: {
			...(extra.metadata ?? {}),
			...(changeReason(ctx) ? { reason: changeReason(ctx) } : {}),
			...(said(ctx, 'x-agent-name', 100) ? { agent: said(ctx, 'x-agent-name', 100) } : {}),
			...(said(ctx, 'x-agent-prompt', 2000) ? { prompt: said(ctx, 'x-agent-prompt', 2000) } : {})
		}
	});
}

// ------------------------------------------------------------------ lookups

export function workspaceById(ctx: Ctx, id: string) {
	const ws = ctx.db.workspaces.find((w) => w.id === id);
	if (!ws) fail(404, 'not_found');
	roleIn(ctx, ws!.id);
	return ws!;
}

export function projectById(ctx: Ctx, id: string) {
	const project = ctx.db.projects.find((p) => p.id === id);
	if (!project) fail(404, 'not_found');
	roleIn(ctx, project!.workspace_id);
	requireScope(ctx, 'projects:read', project!.id);
	return project!;
}

export function environmentById(ctx: Ctx, id: string) {
	const env = ctx.db.environments.find((e) => e.id === id);
	if (!env) fail(404, 'not_found');
	const project = projectById(ctx, env!.project_id);
	return { env: env!, project };
}

export function workspaceView(ctx: Ctx, wsId: string) {
	const ws = ctx.db.workspaces.find((w) => w.id === wsId)!;
	return {
		id: ws.id,
		name: ws.name,
		slug: ws.slug,
		role: roleIn(ctx, ws.id),
		created_at: ws.created_at,
		status:
			ws.status === 'pending_deletion'
				? ('pending_deletion' as const)
				: ctx.db.cloud?.unpaid[ws.id]
					? ('pending_payment' as const)
					: ('active' as const),
		purge_at: ws.purge_at ?? null,
		// platform-billing.md "Currencies": null with platform billing off.
		currency: ctx.db.cloud ? (ws.currency ?? 'IDR') : null
	};
}

export function isOperator(db: MockDb, accountId: string): boolean {
	return db.operators.some((o) => o.account_id === accountId);
}

/** WS-04: owners and admins of any workspace, and operators, must use TOTP. */
export function mfaRequired(db: MockDb, a: MockAccount): boolean {
	if (a.mfa_enabled) return false;
	return (
		isOperator(db, a.id) ||
		db.memberships.some((m) => m.account_id === a.id && (m.role === 'owner' || m.role === 'admin'))
	);
}

export function accountView(db: MockDb, a: MockAccount) {
	return {
		id: a.id,
		email: a.email,
		name: a.name,
		mfa_enabled: a.mfa_enabled,
		mfa_required: mfaRequired(db, a),
		// Every demo account has a password; two-step verification asks for its code instead.
		confirm_with: a.mfa_enabled ? ('totp' as const) : ('password' as const),
		operator: isOperator(db, a.id),
		created_at: a.created_at
	};
}

/** `/v1/admin/*`: cookie sessions of operators only; everyone else gets 404. */
export function requireOperator(ctx: Ctx): MockAccount {
	const p = ctx.principal;
	if (!p) return fail(401, 'unauthenticated');
	if (p.kind !== 'account' || !isOperator(ctx.db, p.account.id)) fail(404, 'not_found');
	return (p as { account: MockAccount }).account;
}

export function tokenView(t: MockToken) {
	return {
		id: t.id,
		name: t.name,
		prefix: t.prefix,
		scopes: t.scopes,
		project_id: t.project_id,
		expires_at: t.expires_at,
		last_used_at: t.last_used_at,
		created_by: t.created_by,
		created_at: t.created_at
	};
}

export function approvalView(a: MockApproval) {
	if (a.status === 'pending' && Date.parse(a.expires_at) < Date.now()) {
		a.status = 'expired';
		a.value = null;
	}
	// The value and what a database approval will do are held server-side only.
	const { value: _secret, payload: _payload, retry_used: _used, ...rest } = a;
	void _secret;
	void _payload;
	void _used;
	return rest;
}

/** The answer for one approval has what a list has only the beginning of. */
export function approvalWhole(a: MockApproval) {
	const view = approvalView(a);
	const held = a.payload?.kind === 'retry' ? a.payload : null;
	return {
		...view,
		resource: { ...view.resource, sql: held?.sql ?? null, exec: held?.exec ?? null }
	};
}

export function paginate<T>(ctx: Ctx, items: T[]) {
	const limit = Math.min(Math.max(Number(ctx.url.searchParams.get('limit') ?? 50) || 50, 1), 100);
	const cursor = ctx.url.searchParams.get('cursor');
	const start = cursor ? Number(atob(cursor)) || 0 : 0;
	const data = items.slice(start, start + limit);
	const next = start + limit < items.length ? btoa(String(start + limit)) : null;
	return { data, next_cursor: next };
}

export function startSession(ctx: Ctx, account: MockAccount): void {
	const session = {
		id: uuid(),
		account_id: account.id,
		created_at: now(),
		last_seen_at: now(),
		ip: '127.0.0.1',
		user_agent: navigator.userAgent,
		confirmed_at: now()
	};
	ctx.db.sessions.push(session);
	ctx.db.current_session = session.id;
}

export function memberWorkspaces(ctx: Ctx, accountId: string) {
	return ctx.db.memberships
		.filter((m) => m.account_id === accountId)
		.map((m) => workspaceView(ctx, m.workspace_id));
}

export function uniqueSlug(taken: string[], name: string): string {
	const base = slugify(name);
	let slug = base;
	for (let i = 2; taken.includes(slug); i++) slug = `${base}-${i}`;
	return slug;
}

export function ownersOf(db: MockDb, workspaceId: string): number {
	return db.memberships.filter((m) => m.workspace_id === workspaceId && m.role === 'owner').length;
}
