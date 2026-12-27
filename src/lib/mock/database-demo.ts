// Demo databases for `?mock=demo` (development only). Names are fixed so the UI and e2e tests can
// rely on them:
//   Storefront/production  k3x9p2m7q4r8tz  paid, ready, pitr (7 days), db-paid-1, sample data
//   Storefront/preview     p7d2m9w4c6h1qa  free, sleeping, daily (7 backups), db-free-1
//   Checkout/production    c8v3n6b2x5z1ka  free, ready (an app keeps it awake), db-free-1
//   Checkout/preview       r2t5y8u1i4o7pe  free, failed (unschedulable), no instance
//   Storefront/feat-onboarding, Search, Billing API and the Workspace DB: none.
import type { Actor } from '#lib/api/types.js';
import {
	told,
	uuid,
	type MockApproval,
	type MockAudit,
	type MockDatabase,
	type MockDb
} from './db';
import { SYSTEM_ACTOR, TIERS, addBackup, createDatabase, newInstance } from './databases';
import { shop } from './sample';

const MIB = 1024 * 1024;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (ms: number) => new Date(ms).toISOString();

/** The UPDATE waiting for approval in the demo: longer than what a list shows of it, but in the small shop. */
export const DEMO_PENDING_UPDATE = shop()
	? "UPDATE orders SET status = 'refunded' WHERE id = 4821"
	: "UPDATE orders SET status = 'refunded', notes = 'Refunded after the payment provider reversed " +
		"the charge (incident 2026-12-10, ticket #4821).' WHERE status = 'paid' AND placed_at BETWEEN " +
		"'2026-12-10 09:40:00+00' AND '2026-12-10 10:05:00+00' AND customer_id IN (SELECT customer_id " +
		"FROM refunds_pending WHERE provider = 'midtrans' AND reversed_at IS NOT NULL) RETURNING id, " +
		'customer_id, total;';

/** The command waiting for approval in the demo. */
const DEMO_COMMAND = [
	'sh',
	'-c',
	'node scripts/receipts.js --resend --since 2026-12-24 < /dev/stdin'
];

export function seedDemoDatabases(db: MockDb, owner: Actor): void {
	const now = Date.now();
	const ws = db.workspaces[0];
	const project = (name: string) => db.projects.find((p) => p.name === name)!;
	const env = (projectName: string, envName: string) =>
		db.environments.find((e) => e.project_id === project(projectName).id && e.name === envName)!;
	const node = (hostname: string) => db.nodes.find((n) => n.hostname === hostname)!;
	const agent = db.tokens.find((t) => t.name === 'Claude Code')!;
	agent.scopes = [
		...new Set([...agent.scopes, 'databases:read' as const, 'databases:write' as const])
	];
	const agentActor: Actor = { type: 'token', id: agent.id, name: agent.name };

	const make = (
		projectName: string,
		envName: string,
		ref: string,
		createdAgo: number,
		catalog: MockDatabase['catalog']
	) => {
		const created = now - createdAgo;
		const database = createDatabase(
			db,
			{
				kind: 'project',
				workspace_id: ws.id,
				project_id: project(projectName).id,
				environment_id: env(projectName, envName).id,
				catalog,
				ref
			},
			created
		);
		database.id = uuid(created);
		database.instance = null;
		database.status = 'ready';
		database.since = created + 2_000;
		return database;
	};
	/** Full backups once a day at about 02:00 for the last `count` days. */
	const daily = (database: MockDatabase, count: number, newestAgo: number) => {
		for (let k = count - 1; k >= 0; k--) {
			const started = now - newestAgo - k * DAY;
			addBackup(database, started, started + 4 * MIN + (k % 3) * 37_000);
		}
	};

	// Storefront production: moved to the paid tier 18 days ago.
	const storefront = make('Storefront', 'production', 'k3x9p2m7q4r8tz', 58 * DAY, 'storefront');
	Object.assign(storefront, {
		tier: 'paid',
		cpu_millis: TIERS.paid.cpu_millis,
		memory_bytes: TIERS.paid.memory_bytes,
		quota_bytes: TIERS.paid.quota_bytes,
		sleep_after_s: null,
		size_bytes: 312 * MIB + 417_792,
		connections: 4,
		last_active: now - 2 * MIN,
		extensions: ['pg_stat_statements', 'pgcrypto', 'citext'],
		installed: ['pg_stat_statements', 'pgcrypto', 'citext']
	} satisfies Partial<MockDatabase>);
	storefront.instance = newInstance(db, node('db-paid-1'), now - 18 * DAY, 'running');
	daily(storefront, 7, 22 * HOUR);
	// A window on Sunday evening UTC (Monday 02:00 in Jakarta) and a Postgres update planned in it.
	storefront.maintenance_window = { weekday: 'sun', hour: 19 };
	const sunday = new Date(now + 10 * MIN);
	sunday.setUTCHours(19, 0, 0, 0);
	while (sunday.getTime() < now + 10 * MIN || sunday.getUTCDay() !== 0) {
		sunday.setUTCDate(sunday.getUTCDate() + 1);
	}
	storefront.maintenance = {
		kind: 'image_update',
		reason: 'Postgres 18.2: security fix',
		starts_at: iso(sunday.getTime()),
		urgent: false,
		started: false
	};

	// Storefront preview: asleep since the afternoon.
	const preview = make('Storefront', 'preview', 'p7d2m9w4c6h1qa', 41 * DAY, 'storefront');
	Object.assign(preview, {
		status: 'sleeping',
		since: now - 3 * HOUR + 10 * MIN,
		size_bytes: 46 * MIB + 81_920,
		last_active: now - 3 * HOUR,
		extensions: ['pgcrypto', 'citext'],
		installed: ['pgcrypto', 'citext']
	} satisfies Partial<MockDatabase>);
	preview.instance = newInstance(db, node('db-free-1'), now - 3 * HOUR + 10 * MIN, 'sleeping');
	daily(preview, 7, 9 * HOUR);

	// Checkout production: free, an application holds connections, so it stays awake.
	const checkout = make('Checkout', 'production', 'c8v3n6b2x5z1ka', 35 * DAY, 'checkout');
	Object.assign(checkout, {
		size_bytes: 21 * MIB + 286_720,
		connections: 2,
		last_active: now - 40_000,
		extensions: ['pgcrypto'],
		installed: ['pgcrypto']
	} satisfies Partial<MockDatabase>);
	checkout.instance = newInstance(db, node('db-free-1'), now - 12 * DAY, 'running');
	daily(checkout, 7, 6 * HOUR);
	// Deleting its expired backups failed twice (#33): storage grows until it works again.
	checkout.retention_failed = {
		at: iso(now - 5 * HOUR),
		error: 'DeleteObjects: 403 AccessDenied (oxarium-backups/c8v3n6b2x5z1ka/base/)'
	};

	// Checkout preview: never placed.
	const failed = make('Checkout', 'preview', 'r2t5y8u1i4o7pe', 2 * HOUR, 'starter');
	Object.assign(failed, {
		status: 'failed',
		status_message: 'unschedulable',
		since: now - 2 * HOUR,
		size_bytes: 0
	} satisfies Partial<MockDatabase>);

	// One temporary login, open for another 40 minutes.
	db.db_sessions.push({
		id: uuid(now - 20 * MIN),
		database_id: storefront.id,
		username: `s_7hq2m4xk.${storefront.ref}`,
		role: 'readonly',
		created_by: owner,
		created_at: iso(now - 20 * MIN),
		expires_at: iso(now + 40 * MIN)
	});

	// Approvals: a restore and a write query waiting, an extension already approved.
	const resource = (database: MockDatabase, detail: string) => ({
		project_id: database.project_id!,
		project_name: project('Storefront').name,
		environment_id: database.environment_id!,
		environment_name: 'production',
		environment_kind: 'production' as const,
		key: null,
		database_id: database.id,
		database_ref: database.ref,
		detail
	});
	const restoreTo = iso(Math.floor((now - 2 * HOUR) / MIN) * MIN);
	const approvals: MockApproval[] = [
		{
			id: uuid(now - 8 * MIN),
			workspace_id: ws.id,
			status: 'pending',
			action: 'database.restore',
			resource: resource(storefront, `restore to ${restoreTo}`),
			requested_by: agentActor,
			requested_at: iso(now - 8 * MIN),
			expires_at: iso(now - 8 * MIN + 7 * DAY),
			decided_by: null,
			decided_at: null,
			note: null,
			value: null,
			reason: 'Roll back the bad migration that cleared order notes two hours ago.',
			payload: { kind: 'restore', target: { time: restoreTo } },
			retry_used: false
		},
		{
			id: uuid(now - 21 * MIN),
			workspace_id: ws.id,
			status: 'pending',
			action: 'database.query',
			resource: resource(storefront, told(DEMO_PENDING_UPDATE)),
			requested_by: agentActor,
			requested_at: iso(now - 21 * MIN),
			expires_at: iso(now - 21 * MIN + 7 * DAY),
			decided_by: null,
			decided_at: null,
			note: null,
			value: null,
			reason: 'Mark the orders whose payments were reversed as refunded.',
			payload: { kind: 'retry', sql: DEMO_PENDING_UPDATE },
			retry_used: false
		},
		{
			id: uuid(now - 2 * DAY),
			workspace_id: ws.id,
			status: 'approved',
			action: 'database.extension_add',
			resource: resource(storefront, 'install citext'),
			requested_by: agentActor,
			requested_at: iso(now - 2 * DAY),
			expires_at: iso(now - 2 * DAY + 7 * DAY),
			decided_by: owner,
			decided_at: iso(now - 2 * DAY + 25 * MIN),
			note: null,
			value: null,
			reason: 'Case-insensitive e-mail lookups for the login form.',
			payload: null,
			retry_used: false
		},
		{
			id: uuid(now - 33 * MIN),
			workspace_id: ws.id,
			status: 'pending',
			action: 'service.update',
			resource: {
				...resource(checkout, 'web in production: replicas 3, memory 512 MiB'),
				project_name: project('Checkout').name,
				database_id: null,
				database_ref: null
			},
			requested_by: agentActor,
			requested_at: iso(now - 33 * MIN),
			expires_at: iso(now - 33 * MIN + 7 * DAY),
			decided_by: null,
			decided_at: null,
			note: null,
			value: null,
			reason: 'More room for the sale that starts on Friday.',
			payload: null,
			retry_used: false
		},
		{
			id: uuid(now - 41 * MIN),
			workspace_id: ws.id,
			status: 'pending',
			action: 'service.exec',
			resource: {
				...resource(checkout, `web in production: ${DEMO_COMMAND.join(' ')}`),
				project_name: project('Checkout').name,
				database_id: null,
				database_ref: null
			},
			requested_by: agentActor,
			requested_at: iso(now - 41 * MIN),
			expires_at: iso(now - 41 * MIN + 7 * DAY),
			decided_by: null,
			decided_at: null,
			note: null,
			value: null,
			reason: 'Send the receipts that failed while the mail provider was down.',
			payload: {
				kind: 'retry',
				exec: {
					command: DEMO_COMMAND,
					env: ['RECEIPT_KEY'],
					stdin_bytes: 2_318,
					timeout_s: 120
				}
			},
			retry_used: false
		}
	];
	db.approvals.push(...approvals);

	// Audit trail.
	const people = db.accounts.map((a): Actor => ({ type: 'account', id: a.id, name: a.name }));
	const sari = people.find((a) => a.name.startsWith('Sari')) ?? owner;
	const event = (
		at: number,
		actor: Actor,
		action: string,
		database: MockDatabase,
		metadata: Record<string, unknown> = {},
		workspace: string | null = ws.id
	): MockAudit => ({
		id: uuid(at),
		workspace_id: workspace,
		occurred_at: iso(at),
		actor,
		action,
		resource: { type: 'database', id: database.id, name: database.ref },
		project_id: database.project_id,
		ip: actor.type === 'system' ? null : '36.72.14.201',
		metadata
	});
	const ago = (ms: number) => now - ms;
	db.audit.push(
		event(ago(58 * DAY), owner, 'database.created', storefront, {
			environment: 'production',
			tier: 'free'
		}),
		event(ago(58 * DAY - 2_000), SYSTEM_ACTOR, 'database.ready', storefront),
		event(ago(41 * DAY), sari, 'database.created', preview, {
			environment: 'preview',
			tier: 'free'
		}),
		event(ago(35 * DAY), owner, 'database.created', checkout, {
			environment: 'production',
			tier: 'free'
		}),
		event(
			ago(18 * DAY + 5 * MIN),
			owner,
			'database.tier_changed',
			storefront,
			{ from: 'free', to: 'paid', node: 'db-paid-1' },
			null
		),
		event(
			ago(18 * DAY),
			owner,
			'database.moved',
			storefront,
			{ from: 'db-free-1', to: 'db-paid-1', force: false },
			null
		),
		event(ago(5 * DAY), owner, 'database.settings_updated', storefront, {
			environment: 'production',
			statement_timeout_ms: { from: 30_000, to: 60_000 }
		}),
		event(ago(4 * DAY), SYSTEM_ACTOR, 'database.oom_killed', storefront, {
			environment: 'production'
		}),
		event(ago(4 * DAY - 20_000), SYSTEM_ACTOR, 'database.crash_loop', storefront, {
			environment: 'production'
		}),
		event(ago(6 * DAY), owner, 'database.credentials_rotated', storefront, {
			environment: 'production',
			role: 'app'
		}),
		event(ago(3 * DAY), sari, 'database.backup_requested', preview, { environment: 'preview' }),
		event(ago(2 * DAY), agentActor, 'approval.requested', storefront, {
			action: 'database.extension_add',
			environment: 'production',
			detail: 'install citext'
		}),
		event(ago(2 * DAY - 25 * MIN), owner, 'approval.approved', storefront, {
			action: 'database.extension_add'
		}),
		event(ago(2 * DAY - 25 * MIN), agentActor, 'database.extension_added', storefront, {
			environment: 'production',
			extension: 'citext'
		}),
		event(ago(2 * HOUR), owner, 'database.created', failed, {
			environment: 'preview',
			tier: 'free'
		}),
		event(ago(2 * HOUR - 1_000), SYSTEM_ACTOR, 'database.failed', failed, {
			reason: 'unschedulable'
		}),
		event(ago(35 * MIN), owner, 'database.query', storefront, {
			environment: 'production',
			statement: "SELECT count(*) FROM orders WHERE status = 'refunded'",
			read_only: true,
			command_tag: 'SELECT 1'
		}),
		event(ago(21 * MIN), agentActor, 'approval.requested', storefront, {
			action: 'database.query',
			environment: 'production',
			detail: told(DEMO_PENDING_UPDATE)
		}),
		event(ago(20 * MIN), owner, 'database.session_created', storefront, {
			environment: 'production',
			role: 'readonly',
			ttl_s: 3600,
			username: `s_7hq2m4xk.${storefront.ref}`
		}),
		event(ago(8 * MIN), agentActor, 'approval.requested', storefront, {
			action: 'database.restore',
			environment: 'production',
			detail: `restore to ${restoreTo}`
		})
	);
}
