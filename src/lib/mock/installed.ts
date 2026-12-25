// `?mock=installed`: the mock as the released self-hosted server answers right after an install
// with only Enter, so the screens are tried in the state where a real server shows them first. The
// installer's owner is signed in (an operator), with the workspace the installer named, this one
// machine and one project with the database somebody makes first: no user, no deployment, no
// variable of their own. No bucket: the server keeps the backups and the logs on its own disk
// (./instance, `server`), and there are no builds.
// `/v1/meta` sends exactly the features that server sends; a call that server does not have
// answers 404, and the balances (off unless the operator turns them on) answer 501.
import { createDatabase } from './databases';
import { addNode } from './fleet';
import { DEMO_TOTP_SECRET, emptyDb, uuid, type MockDb } from './db';
import { RELEASED_ROUTES } from './released-routes';

/**
 * What backend af2e5eb sends on an install with databases, compute and sign-in configured (the
 * installer's default): the fixed list, then databases, compute, analytics (embedded: overview and
 * realtime only), auth and billing. No ledger (`LEDGER=on`), no GitHub (not set up), no
 * platform billing (the hosted edition's).
 */
export const INSTALLED_FEATURES = [
	'projects',
	'environments',
	'variables',
	'members',
	'tokens',
	'approvals',
	'audit',
	'mfa',
	'fleet',
	'alerts',
	'databases',
	'compute',
	'analytics',
	'analytics_v2',
	'analytics_v2_embedded',
	'auth',
	'billing',
	'instance_backups',
	'logs'
] as const;

const released = RELEASED_ROUTES.map((route) => {
	const [method, path] = route.split(' ') as [string, string];
	const pattern = path.split(':').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
	return { method, regex: new RegExp(`^${pattern.join('[^/]+')}$`) };
});

/** The status the released server answers instead of the mock, or null when it has the call. */
export function installedRefusal(method: string, path: string): 404 | 501 | null {
	if (!released.some((r) => r.method === method && r.regex.test(path))) return 404;
	if (/\/(ledgers|balances)(\/|$)/.test(path)) return 501;
	return null;
}

export function installedDb(): MockDb {
	const db = emptyDb();
	const at = new Date().toISOString();
	const owner = {
		id: uuid(),
		email: 'owner@example.com',
		name: 'Owner',
		password: 'password1234',
		created_at: at,
		// An operator sets up the second step before anything else (WS-04): the server's state
		// once its owner has done that, so every screen after it opens.
		mfa_enabled: true,
		totp_secret: DEMO_TOTP_SECRET,
		totp_pending: null,
		recovery_codes: ['inst-rec1-0001', 'inst-rec2-0002']
	};
	const ws = { id: uuid(), name: 'Site', slug: 'site', created_at: at };
	const project = {
		id: uuid(),
		workspace_id: ws.id,
		name: 'First try',
		slug: 'first-try',
		created_at: at,
		updated_at: at
	};
	db.installed = true;
	db.accounts.push(owner);
	db.workspaces.push(ws);
	db.memberships.push({ workspace_id: ws.id, account_id: owner.id, role: 'owner', joined_at: at });
	db.operators.push({ account_id: owner.id, granted_at: at });
	db.projects.push(project);
	const production = {
		id: uuid(),
		project_id: project.id,
		name: 'production',
		kind: 'production' as const,
		created_at: at
	};
	db.environments.push(production);
	const session = {
		id: uuid(),
		account_id: owner.id,
		created_at: at,
		last_seen_at: at,
		ip: '127.0.0.1',
		user_agent: navigator.userAgent,
		confirmed_at: at
	};
	db.sessions.push(session);
	db.current_session = session.id;
	// One machine runs everything.
	addNode(db, 'system', Date.now(), 'ready');
	// The first database, made ten minutes ago: ready, with its first backup.
	createDatabase(
		db,
		{
			kind: 'project',
			workspace_id: ws.id,
			project_id: project.id,
			environment_id: production.id,
			catalog: 'starter'
		},
		Date.now() - 10 * 60_000
	);
	return db;
}
