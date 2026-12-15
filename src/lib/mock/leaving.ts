// Leaving the cloud (contract leaving.md): a workspace's deletion is scheduled and can be undone
// until purge_at, its data can be exported, and an account can be deleted. The mock never
// purges: a workspace pending deletion stays until restored.
import type { components } from '#lib/api/schema-draft.js';
import {
	audit,
	DAY,
	empty,
	fail,
	json,
	now,
	requireAccount,
	requireOperator,
	requireRole,
	str,
	workspaceById,
	workspaceView,
	type Ctx,
	type Handler
} from './context';
import { uuid, type MockWorkspace } from './db';

type WorkspaceExport = components['schemas']['WorkspaceExport'];

/** Exports per workspace, newest first. */
const exportsOf = new WeakMap<MockWorkspace, WorkspaceExport[]>();

function restore(ctx: Ctx, ws: MockWorkspace) {
	if (ws.status !== 'pending_deletion') fail(409, 'conflict');
	ws.status = ws.status_before ?? 'active';
	delete ws.status_before;
	delete ws.purge_at;
	audit(ctx, ws.id, 'workspace.restored', { type: 'workspace', id: ws.id, name: ws.name });
	return json(200, workspaceView(ctx, ws.id));
}

/** A ready export a moment after it was asked for, like the job's "within minutes". */
function settle(item: WorkspaceExport) {
	if (item.status !== 'preparing' || Date.now() - Date.parse(item.requested_at) < 1500) return;
	item.status = 'ready';
	item.ready_at = now();
	item.expires_at = new Date(Date.now() + 7 * DAY).toISOString();
	item.files = [
		{
			name: 'workspace.json',
			kind: 'metadata',
			url: 'data:application/json,{}',
			size_bytes: 4812,
			error: null
		}
	];
}

export const leavingRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'DELETE',
		'/v1/workspaces/:ws',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'owner');
			if (str(ctx.body, 'confirm_name') !== ws.name) fail(422, 'confirmation_mismatch');
			if (ws.status === 'pending_deletion') fail(409, 'conflict');
			ws.status_before = ws.status;
			ws.status = 'pending_deletion';
			ws.purge_at = new Date(Date.now() + 30 * DAY).toISOString();
			ctx.db.invitations = ctx.db.invitations.filter((i) => i.workspace_id !== ws.id);
			audit(ctx, ws.id, 'workspace.deletion_requested', {
				type: 'workspace',
				id: ws.id,
				name: ws.name
			});
			return json(202, workspaceView(ctx, ws.id));
		}
	],
	[
		'POST',
		'/v1/workspaces/:ws/restore',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'owner');
			return restore(ctx, ws);
		}
	],
	[
		'POST',
		'/v1/admin/workspaces/:workspace/restore',
		(ctx) => {
			requireOperator(ctx);
			const ws = ctx.db.workspaces.find((w) => w.id === ctx.params.workspace);
			if (!ws) fail(404, 'not_found');
			return restore(ctx, ws!);
		}
	],
	[
		'GET',
		'/v1/workspaces/:ws/exports',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'owner');
			const list = exportsOf.get(ws) ?? [];
			list.forEach(settle);
			return json(200, { data: list });
		}
	],
	[
		'POST',
		'/v1/workspaces/:ws/exports',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'owner');
			const list = exportsOf.get(ws) ?? [];
			// One a day.
			if (list.some((e) => Date.now() - Date.parse(e.requested_at) < DAY))
				fail(429, 'rate_limited');
			const item: WorkspaceExport = {
				id: uuid(),
				workspace_id: ws.id,
				status: 'preparing',
				requested_at: now(),
				ready_at: null,
				expires_at: null,
				error: null,
				files: []
			};
			exportsOf.set(ws, [item, ...list]);
			audit(ctx, ws.id, 'workspace.export_requested', {
				type: 'workspace',
				id: ws.id,
				name: ws.name
			});
			return json(202, item);
		}
	],
	[
		'DELETE',
		'/v1/me',
		(ctx) => {
			const account = requireAccount(ctx);
			if (str(ctx.body, 'confirm_email') !== account.email) fail(422, 'confirmation_mismatch');
			const { db } = ctx;
			const owned = db.memberships.filter((m) => m.account_id === account.id && m.role === 'owner');
			const blocked = owned.some((m) => {
				const ws = db.workspaces.find((w) => w.id === m.workspace_id);
				const others = db.memberships.some(
					(o) => o.workspace_id === m.workspace_id && o.account_id !== account.id
				);
				return others || ws?.status !== 'pending_deletion';
			});
			if (blocked || db.operators.some((o) => o.account_id === account.id)) fail(409, 'conflict');
			db.sessions = db.sessions.filter((s) => s.account_id !== account.id);
			db.current_session = null;
			db.memberships = db.memberships.filter(
				(m) => m.account_id !== account.id || m.role === 'owner'
			);
			account.email = `deleted-${account.id}@deleted.invalid`;
			account.name = 'Deleted user';
			return empty();
		}
	]
];
