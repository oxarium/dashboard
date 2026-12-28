// In-memory state of the development mock. Persisted to sessionStorage so a reload keeps the
// mock "server" state (development only; this module is never part of a production build).
import { seedDemoDatabases } from './database-demo';
import type { GithubApp } from '#lib/features/compute/deploys-api.js';
import type { MockAddon } from './addons';
import type { MockApp } from './apps';
import { seedDemoCompute, type MockCompute, type MockGithub } from './compute';
import { seedDemoPillars, type MockPillars, type MockWorkspaceAuth } from './pillars';
import type { DataApiSetting, MockCreatedTable, MockDataApi, MockTableSecurity } from './data-api';
import type { Connection } from '#lib/features/billing/api.js';
import type { WebhookSigningKey } from '#lib/features/webhooks/api.js';
import { seedDemoLedgers, type MockLedgers } from './ledger';
import { seedPlatformDemo, type MockPlatform } from './platform';
import type { Currency, PlatformCheckout, PlatformPlanName } from '#lib/features/platform/api.js';
import { newCheckout } from './pay';
import { seedDemoWebhooks, type MockWebhooks } from './webhooks';
import type { MockAlerts, MockStatus } from './alerts';
import type { MockInstallation } from './instance';
import { seedDemoSandboxes, type MockSandbox } from './sandboxes';
import type { MockUpgrade } from './release';
import { addNode, createJoinToken, newWorkload, setNodeState, settle } from './fleet';
import type {
	Actor,
	ApprovalAction,
	ApprovalStatus,
	AuditEvent,
	Capacity,
	ContainerSpec,
	DatabaseKind,
	DatabaseStatus,
	DatabaseStatusMessage,
	DatabaseTier,
	DbRole,
	EnvironmentKind,
	ExtensionName,
	InstanceState,
	MaintenanceWindow,
	NodeStatus,
	Pool,
	RestoreTarget,
	Role,
	ScheduledMaintenance,
	TokenScope,
	UnschedulableReason,
	WorkspaceDatabaseGrant
} from '#lib/api/types.js';

export type MockAccount = {
	id: string;
	email: string;
	name: string;
	password: string;
	created_at: string;
	mfa_enabled: boolean;
	totp_secret: string | null;
	totp_pending: string | null;
	recovery_codes: string[];
};
export type MockSession = {
	id: string;
	account_id: string;
	created_at: string;
	last_seen_at: string;
	ip: string | null;
	user_agent: string | null;
	/** The last sign-in or `POST /v1/auth/confirm` of this session (README "Recent sign-in"). */
	confirmed_at?: string;
};
export type MockWorkspace = {
	id: string;
	name: string;
	slug: string;
	created_at: string;
	/** What the workspace pays in (cloud); IDR where it was never chosen. */
	currency?: Currency;
	/** Set by hand (a test, the console): e.g. `suspended`, its renewal was not paid. */
	status?: 'active' | 'pending_payment' | 'grace' | 'suspended' | 'pending_deletion';
	/** leaving.md: while pending deletion, when it is purged and the status it returns to. */
	purge_at?: string;
	status_before?: MockWorkspace['status'];
};
export type MockMembership = {
	workspace_id: string;
	account_id: string;
	role: Role;
	joined_at: string;
};
export type MockInvitation = {
	id: string;
	workspace_id: string;
	email: string;
	role: Role;
	token: string;
	invited_by: Actor;
	expires_at: string;
	created_at: string;
};
export type MockProject = {
	id: string;
	workspace_id: string;
	name: string;
	slug: string;
	created_at: string;
	updated_at: string;
	/** The app it is, when it came from the app store or a compose file (./apps). */
	app?: { slug: string | null; name: string; logo_url: string | null };
};
export type MockEnvironment = {
	id: string;
	project_id: string;
	name: string;
	kind: EnvironmentKind;
	created_at: string;
};
export type MockVariable = {
	environment_id: string;
	key: string;
	value: string;
	/** Written by the platform (database URLs): users cannot set or delete it. */
	managed: boolean;
	/** Builds see it too. */
	build?: boolean;
	/** Given by something that was added to the project (./addons). */
	addon?: { id: string; name: string };
	updated_at: string;
	updated_by: Actor;
};
export type MockToken = {
	id: string;
	workspace_id: string;
	name: string;
	prefix: string;
	secret: string;
	scopes: TokenScope[];
	project_id: string | null;
	expires_at: string | null;
	last_used_at: string | null;
	created_by: Actor;
	creator_id: string;
	created_at: string;
};
/** `resource.detail`: of a longer text the beginning, and that is the first thing it says. */
export function told(text: string): string {
	const all = [...text];
	return all.length <= 300
		? text
		: `[the first 240 of ${all.length} characters] ${all.slice(0, 240).join('')}`;
}

/** What a database approval does once approved (held server-side, never returned). */
export type DatabaseApprovalPayload =
	| { kind: 'create'; environment_id: string }
	| { kind: 'backup' }
	| { kind: 'restore'; target: RestoreTarget }
	| { kind: 'rotate'; role: 'app' | 'migration'; immediately?: boolean }
	| { kind: 'extension'; name: ExtensionName; install: boolean }
	/**
	 * database.session / database.query / service.exec: nothing runs; the requester retries with
	 * X-Approval-Id. `sql` and `exec` are in the answer for this one approval, not in lists.
	 */
	| {
			kind: 'retry';
			sql?: string;
			exec?: { command: string[]; env: string[]; stdin_bytes: number | null; timeout_s: number };
	  };

export type MockApproval = {
	id: string;
	workspace_id: string;
	status: ApprovalStatus;
	action: ApprovalAction | 'service.exec';
	resource: {
		project_id: string;
		project_name: string;
		environment_id: string;
		environment_name: string;
		environment_kind: EnvironmentKind;
		/** variable.* only */
		key: string | null;
		replaces_existing?: boolean;
		database_id?: string | null;
		database_ref?: string | null;
		detail?: string | null;
		/** data_api.update only: every setting as it was asked for. */
		data_api?: DataApiSetting;
	};
	requested_by: Actor;
	requested_at: string;
	expires_at: string;
	decided_by: Actor | null;
	decided_at: string | null;
	note: string | null;
	/** Held server-side only; never returned by the API (data_api.update: the setting it was asked over). */
	value: string | null;
	reason: string | null;
	/** database.* only, server-side: what approving does. */
	payload?: DatabaseApprovalPayload | null;
	/** database.session / database.query: the single-use retry was spent. */
	retry_used?: boolean;
};
/** `workspace_id` is null for instance-level events (fleet, operators: `/v1/admin/audit`). */
export type MockAudit = AuditEvent & { workspace_id: string | null };

// ------------------------------------------------------------------ fleet (iteration 2)

export type MockOperator = { account_id: string; granted_at: string };
export type MockNode = {
	id: string;
	hostname: string;
	pool: Pool;
	status: NodeStatus;
	drained: boolean;
	labels: Record<string, string>;
	capacity: Capacity;
	overlay_address: string;
	instance_subnet: string;
	advertise_address: string | null;
	agent_version: string;
	arch: string;
	joined_at: string;
	last_report_at: string | null;
	/** Simulation: whether the agent still reports (see `window.oxariumMock.node`). */
	alive: boolean;
};
export type MockJoinToken = {
	id: string;
	pool: Pool;
	secret: string;
	expires_at: string;
	created_by: Actor;
	created_at: string;
	used: boolean;
	/** Simulation: a server runs the command at this time (ms), or never (null). */
	join_at: number | null;
};
export type MockWorkload = {
	id: string;
	name: string;
	pool: Pool;
	replicas: number;
	generation: number;
	spec: ContainerSpec;
	unschedulable_reason: UnschedulableReason | null;
	created_at: string;
	updated_at: string;
};
export type MockInstance = {
	id: string;
	workload_id: string;
	node_id: string;
	generation: number;
	state: InstanceState;
	/** When the current state began (ms): drives the simulated progression. */
	since: number;
	address: string | null;
	restarts: number;
	started_at: string | null;
	message: string | null;
};

// ------------------------------------------------------------------ databases (iteration 3)

/** A Postgres instance of a database. Not a workload instance: it has its own lifecycle. */
export type MockDbInstance = {
	id: string;
	node_id: string;
	state: InstanceState;
	since: number;
	address: string | null;
	started_at: string | null;
};
export type MockBackup = {
	name: string;
	started_at: string;
	finished_at: string;
	size_bytes: number;
};
/** Which sample schema and rows a database serves (see ./catalog). */
export type SampleCatalogName = 'storefront' | 'checkout' | 'starter' | 'workspace';
export type MockDatabase = {
	id: string;
	ref: string;
	/** `apps`: the Postgres that the workspace's apps share (contract apps.md). */
	kind: DatabaseKind | 'apps';
	workspace_id: string;
	project_id: string | null;
	environment_id: string | null;
	tier: DatabaseTier;
	status: DatabaseStatus;
	status_message: DatabaseStatusMessage | null;
	/** When the current status began (ms): drives the simulated progression. */
	since: number;
	size_bytes: number;
	quota_bytes: number;
	cpu_millis: number;
	memory_bytes: number;
	/** Application connections while awake (0 lets a free database fall asleep). */
	connections: number;
	/** Last query, schema read or login (ms). */
	last_active: number | null;
	sleep_after_s: number | null;
	statement_timeout_ms: number;
	/** Extensions in the spec. */
	extensions: ExtensionName[];
	/** Extensions present in the database (lags the spec while installing or dropping). */
	installed: ExtensionName[];
	extension_changes: { name: ExtensionName; install: boolean; at: number }[];
	backups: MockBackup[];
	/** A requested full backup finishes at this time (ms). */
	backup_due: number | null;
	catalog: SampleCatalogName;
	/** Workspace DB: table grants per project id on the `shared` schema. */
	access: Record<string, WorkspaceDatabaseGrant[]>;
	instance: MockDbInstance | null;
	/** The replacement built during a restore or move (make-before-break). */
	next: MockDbInstance | null;
	/** When deleting expired backups last failed, and why (#33); absent after a success. */
	retention_failed?: { at: string; error: string };
	/** Logins whose old password still works after a rotation: until when (ms). */
	previous_until?: Record<string, number>;
	/** Restore into a new database (#30): the source and the point. */
	restored_from?: { database_id: string; ref: string; target: RestoreTarget };
	/** The hour a week planned work may start in (#35); absent or null: none. */
	maintenance_window?: MaintenanceWindow | null;
	/** Planned work not finished yet (#35). */
	maintenance?: ScheduledMaintenance | null;
	/** What the Data API sees of each table, by `schema.name` (see ./data-api). */
	table_security?: Record<string, MockTableSecurity>;
	/** Tables made in the console's form; the sample catalog never changes. */
	created_tables?: MockCreatedTable[];
	created_at: string;
};
export type MockDbSession = {
	id: string;
	database_id: string;
	username: string;
	role: DbRole;
	created_by: Actor;
	created_at: string;
	expires_at: string;
};

/** The cloud edition's own state (see ./cloud). Absent: a self-hosted server. */
export type MockCloud = {
	/** Sign-in links as mailed, oldest first. */
	links: { token: string; email: string; return_to: string; expires_at: number; used: boolean }[];
	/** Workspaces created on a paid plan and not paid yet, by workspace id. */
	unpaid: Record<
		string,
		{ plan: PlatformPlanName; checkout: PlatformCheckout; created_at: number }
	>;
	/** Workspaces whose first platform payment is in: their currency is fixed from then on. */
	paid?: string[];
	/** An upgrade asked for and not paid yet, by workspace id: the plan switches when it is paid. */
	upgrades?: Record<string, { plan: PlatformPlanName; checkout: PlatformCheckout }>;
	/** A larger compute size asked for one service and not paid yet, by workspace id. */
	addons?: Record<
		string,
		{
			size: string;
			project_id: string;
			environment_id: string;
			service_id: string;
			plan: PlatformPlanName;
			checkout: PlatformCheckout;
		}
	>;
};

export type MockDb = {
	version: 13;
	setup_token: string;
	current_session: string | null;
	accounts: MockAccount[];
	sessions: MockSession[];
	mfa_tickets: { ticket: string; account_id: string; expires_at: number }[];
	failed_logins: Record<string, number[]>;
	workspaces: MockWorkspace[];
	memberships: MockMembership[];
	invitations: MockInvitation[];
	projects: MockProject[];
	environments: MockEnvironment[];
	variables: MockVariable[];
	tokens: MockToken[];
	approvals: MockApproval[];
	audit: MockAudit[];
	operators: MockOperator[];
	nodes: MockNode[];
	join_tokens: MockJoinToken[];
	workloads: MockWorkload[];
	instances: MockInstance[];
	databases: MockDatabase[];
	db_sessions: MockDbSession[];
	cloud?: MockCloud;
	/**
	 * Says `edition: cloud` without the cloud's sign-in and payment state (`?mock=demo-cloud`):
	 * the demo as an operator of the hosted cloud sees it, admin console included.
	 */
	hosted?: true;
	/** Answers as the released self-hosted server right after its install (`?mock=installed`). */
	installed?: true;
	/** Services, deployments and domains per project id (see ./compute). */
	compute?: Record<string, MockCompute>;
	/** GitHub App installations by workspace id. */
	github?: Record<string, MockGithub>;
	/** The instance's GitHub App, once an operator registered one. */
	github_app?: GithubApp | null;
	/** Auth, billing and analytics per project id (see ./pillars). */
	pillars?: Record<string, MockPillars>;
	/** End-user sign-in settings and workspace attributes, by workspace id. */
	workspace_auth?: Record<string, MockWorkspaceAuth>;
	data_api?: Record<string, MockDataApi>;
	/** What a project that is an app was installed from, by project id (see ./apps). */
	apps?: Record<string, MockApp>;
	/** What was added to projects from the catalogue: its services stand in `compute` by its id. */
	addons?: MockAddon[];
	/** Those that live and those of the last seven days (see ./sandboxes). */
	sandboxes?: MockSandbox[];
	/** What all of them have together on a server, in MiB; null or absent: a quarter of it. */
	sandboxes_mb?: number | null;
	/** Default payment connections by workspace id. */
	workspace_connections?: Record<string, Connection[]>;
	/** Webhook endpoints and deliveries by environment id; signing keys by project id. */
	webhooks?: Record<string, MockWebhooks>;
	/** Ledgers by workspace id. */
	ledgers?: Record<string, MockLedgers>;
	/** Platform billing: plans, plan periods and the platform's invoices (see ./platform). */
	platform?: MockPlatform;
	webhook_keys?: Record<string, WebhookSigningKey[]>;
	/** Alert rules, channels and fired alerts by workspace id (see ./alerts). */
	alerts?: Record<string, MockAlerts>;
	/** The status page's incidents. */
	status?: MockStatus;
	/** The installation's own backup and storage settings (see ./instance). */
	installation?: MockInstallation;
	upgrade?: MockUpgrade;
};

export const MOCK_SETUP_TOKEN = 'mock-setup-token';
const STORAGE_KEY = 'oxarium-mock-db';

/** UUIDv7 (time ordered), as the real API uses. */
export function uuid(at = Date.now()): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	let time = at;
	for (let i = 5; i >= 0; i--) {
		bytes[i] = time & 0xff;
		time = Math.floor(time / 256);
	}
	bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
	bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function randomToken(bytes = 24): string {
	return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
		b.toString(36).padStart(2, '0')
	)
		.join('')
		.slice(0, bytes + 8);
}

export function slugify(name: string): string {
	return (
		name
			.normalize('NFKD')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 48) || 'item'
	);
}

export function emptyDb(): MockDb {
	return {
		version: 13,
		setup_token: MOCK_SETUP_TOKEN,
		current_session: null,
		accounts: [],
		sessions: [],
		mfa_tickets: [],
		failed_logins: {},
		workspaces: [],
		memberships: [],
		invitations: [],
		projects: [],
		environments: [],
		variables: [],
		tokens: [],
		approvals: [],
		audit: [],
		operators: [],
		nodes: [],
		join_tokens: [],
		workloads: [],
		instances: [],
		databases: [],
		db_sessions: []
	};
}

export function loadDb(): MockDb {
	try {
		const raw = sessionStorage.getItem(STORAGE_KEY);
		if (raw) {
			const parsed = JSON.parse(raw) as MockDb;
			if (parsed.version === 13) return parsed;
		}
	} catch {
		// fall through to a fresh database
	}
	return emptyDb();
}

export function saveDb(db: MockDb): void {
	try {
		sessionStorage.setItem(STORAGE_KEY, JSON.stringify(db));
	} catch {
		// quota or private mode: keep in memory only
	}
}

const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

/**
 * TOTP secret of the demo owner (rani@example.com), so the second sign-in step can be used in
 * development: add it to an authenticator app, or compute codes in tests.
 */
export const DEMO_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DP';
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** A realistic workspace for clicking around (`?mock=demo`). Signs in as the owner. */
export function demoDb(): MockDb {
	const db = emptyDb();
	const people: [string, string, Role][] = [
		['Rani Wijaya', 'rani@example.com', 'owner'],
		['Dimas Pratama', 'dimas@example.com', 'admin'],
		['Sari Lestari', 'sari@example.com', 'developer'],
		['Budi Santoso', 'budi@example.com', 'viewer']
	];
	const ws: MockWorkspace = {
		id: uuid(Date.now() - 90 * DAY),
		name: 'Acme',
		slug: 'acme',
		created_at: iso(90 * DAY)
	};
	db.workspaces.push(ws);
	for (const [index, [name, email, role]] of people.entries()) {
		const account: MockAccount = {
			id: uuid(Date.now() - (90 - index) * DAY),
			email,
			name,
			password: 'password1234',
			created_at: iso((90 - index) * DAY),
			mfa_enabled: false,
			totp_secret: null,
			totp_pending: null,
			recovery_codes: []
		};
		db.accounts.push(account);
		db.memberships.push({
			workspace_id: ws.id,
			account_id: account.id,
			role,
			joined_at: account.created_at
		});
	}
	const owner = db.accounts[0];
	const ownerActor: Actor = { type: 'account', id: owner.id, name: owner.name };
	// Rani runs the installation: operator with two-step verification on. Dimas is an operator
	// too but has not turned it on yet, so the requirement (WS-04) can be tried by signing in as him.
	owner.mfa_enabled = true;
	owner.totp_secret = DEMO_TOTP_SECRET;
	owner.recovery_codes = ['demo-rec1-0001', 'demo-rec2-0002'];
	db.operators.push(
		{ account_id: owner.id, granted_at: owner.created_at },
		{ account_id: db.accounts[1].id, granted_at: iso(30 * DAY) }
	);
	const session: MockSession = {
		id: uuid(),
		account_id: owner.id,
		created_at: iso(2 * HOUR),
		last_seen_at: iso(0),
		ip: '127.0.0.1',
		user_agent: navigator.userAgent,
		// The demo signs in as it opens: a recent sign-in, as after a real one.
		confirmed_at: iso(0)
	};
	db.sessions.push(
		session,
		{
			id: uuid(Date.now() - 3 * DAY),
			account_id: owner.id,
			created_at: iso(3 * DAY),
			last_seen_at: iso(5 * HOUR),
			ip: '36.72.14.201',
			user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'
		},
		{
			id: uuid(Date.now() - 12 * DAY),
			account_id: owner.id,
			created_at: iso(12 * DAY),
			last_seen_at: iso(2 * DAY),
			ip: '114.124.6.9',
			user_agent:
				'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1'
		}
	);
	db.current_session = session.id;

	const projects = ['Storefront', 'Checkout', 'Search', 'Billing API'];
	const keysByProject: Record<string, string[]> = {
		Storefront: ['DATABASE_URL', 'OPENAI_API_KEY', 'SESSION_SECRET', 'SMTP_PASSWORD'],
		Checkout: [
			'DATABASE_URL',
			'MIDTRANS_SERVER_KEY',
			'MIDTRANS_CLIENT_KEY',
			'SESSION_SECRET',
			'XENDIT_SECRET_KEY'
		],
		Search: ['DATABASE_URL', 'ANTHROPIC_API_KEY', 'WEBHOOK_SIGNING_KEY'],
		'Billing API': ['DATABASE_URL', 'LEDGER_HMAC_KEY', 'SESSION_SECRET']
	};
	for (const [index, name] of projects.entries()) {
		const created = (60 - index * 10) * DAY;
		const project: MockProject = {
			id: uuid(Date.now() - created),
			workspace_id: ws.id,
			name,
			slug: slugify(name),
			created_at: iso(created),
			updated_at: iso(index * 2 * DAY + HOUR)
		};
		db.projects.push(project);
		const envNames: [string, EnvironmentKind][] = [['production', 'production']];
		if (index < 2) envNames.push(['preview', 'preview']);
		if (index === 0) envNames.push(['feat-onboarding', 'preview']);
		for (const [envName, kind] of envNames) {
			const env: MockEnvironment = {
				id: uuid(Date.now() - created + MIN),
				project_id: project.id,
				name: envName,
				kind,
				created_at: iso(created - MIN)
			};
			db.environments.push(env);
			for (const [k, key] of (keysByProject[name] ?? []).entries()) {
				if (kind === 'preview' && k > 2) continue;
				db.variables.push({
					environment_id: env.id,
					key,
					value: 'mock-value',
					managed: false,
					updated_at: iso((k + 1) * 7 * HOUR + index * DAY),
					updated_by: k % 3 === 2 ? { type: 'token', id: null, name: 'Claude Code' } : ownerActor
				});
			}
		}
	}

	const agentToken: MockToken = {
		id: uuid(Date.now() - 20 * DAY),
		workspace_id: ws.id,
		name: 'Claude Code',
		prefix: 'oxt_7hQm',
		secret: 'oxt_7hQmDemoSecretNotReal',
		scopes: ['projects:read', 'variables:read', 'variables:write'],
		project_id: null,
		expires_at: new Date(Date.now() + 70 * DAY).toISOString(),
		last_used_at: iso(25 * MIN),
		created_by: ownerActor,
		creator_id: owner.id,
		created_at: iso(20 * DAY)
	};
	const ciToken: MockToken = {
		id: uuid(Date.now() - 40 * DAY),
		workspace_id: ws.id,
		name: 'GitHub Actions',
		prefix: 'oxt_c2Lx',
		secret: 'oxt_c2LxDemoSecretNotReal',
		scopes: ['projects:read', 'variables:read'],
		project_id: db.projects[1].id,
		expires_at: null,
		last_used_at: iso(3 * DAY),
		created_by: ownerActor,
		creator_id: owner.id,
		created_at: iso(40 * DAY)
	};
	db.tokens.push(agentToken, ciToken);
	for (const v of db.variables) {
		if (v.updated_by.type === 'token')
			v.updated_by = { type: 'token', id: agentToken.id, name: agentToken.name };
	}

	const agentActor: Actor = { type: 'token', id: agentToken.id, name: agentToken.name };
	const prodOf = (projectName: string) => {
		const project = db.projects.find((p) => p.name === projectName)!;
		const env = db.environments.find(
			(e) => e.project_id === project.id && e.kind === 'production'
		)!;
		return { project, env };
	};
	const approval = (
		projectName: string,
		key: string,
		status: ApprovalStatus,
		minutesAgo: number,
		replaces: boolean,
		decided?: { by: Actor; note?: string },
		reason: string | null = null
	): MockApproval => {
		const { project, env } = prodOf(projectName);
		return {
			id: uuid(Date.now() - minutesAgo * MIN),
			workspace_id: ws.id,
			status,
			action: 'variable.set',
			resource: {
				project_id: project.id,
				project_name: project.name,
				environment_id: env.id,
				environment_name: env.name,
				environment_kind: env.kind,
				key,
				replaces_existing: replaces
			},
			requested_by: agentActor,
			requested_at: iso(minutesAgo * MIN),
			expires_at: new Date(Date.now() - minutesAgo * MIN + 7 * DAY).toISOString(),
			decided_by: decided?.by ?? null,
			decided_at: decided ? iso((minutesAgo - 10) * MIN) : null,
			note: decided?.note ?? null,
			value: status === 'pending' ? 'mock-value' : null,
			reason
		};
	};
	db.approvals.push(
		approval(
			'Checkout',
			'MIDTRANS_SERVER_KEY',
			'pending',
			14,
			true,
			undefined,
			'Rotate the Midtrans server key after the sandbox key was found in a CI log.'
		),
		approval(
			'Storefront',
			'SENTRY_DSN',
			'pending',
			52,
			false,
			undefined,
			'Send production errors to Sentry so the checkout timeouts can be traced.'
		),
		approval('Search', 'ANTHROPIC_API_KEY', 'approved', 3 * 60, true, { by: ownerActor }),
		approval('Billing API', 'LEDGER_HMAC_KEY', 'rejected', 26 * 60, true, {
			by: ownerActor,
			note: 'Rotasi kunci ledger dijadwalkan minggu depan.'
		}),
		approval('Checkout', 'XENDIT_SECRET_KEY', 'expired', 9 * 24 * 60, true)
	);

	db.invitations.push({
		id: uuid(Date.now() - DAY),
		workspace_id: ws.id,
		email: 'agus@example.com',
		role: 'developer',
		token: 'demo-invite-token',
		invited_by: ownerActor,
		expires_at: new Date(Date.now() + 6 * DAY).toISOString(),
		created_at: iso(DAY)
	});

	// A long audit trail to exercise infinite scroll and virtualization.
	const actions = [
		'account.login',
		'variable.set',
		'project.renamed',
		'environment.created',
		'token.used_first',
		'approval.requested',
		'approval.approved',
		'member.role_changed',
		'variable.deleted',
		'account.login_failed'
	];
	const actors: Actor[] = [
		ownerActor,
		agentActor,
		{ type: 'account', id: db.accounts[1].id, name: db.accounts[1].name },
		{ type: 'system', id: null, name: 'System' }
	];
	for (let i = 0; i < 640; i++) {
		const project = db.projects[i % db.projects.length];
		const action = actions[i % actions.length];
		const actor = actors[(i * 7) % actors.length];
		const at = Date.now() - i * 37 * MIN - (i % 5) * MIN;
		db.audit.push({
			id: uuid(at),
			workspace_id: ws.id,
			occurred_at: new Date(at).toISOString(),
			actor,
			action,
			resource: action.startsWith('variable')
				? {
						type: 'variable',
						id: null,
						name: ['DATABASE_URL', 'SESSION_SECRET', 'SMTP_PASSWORD'][i % 3]
					}
				: action.startsWith('account')
					? { type: 'account', id: actor.id ?? null, name: actor.name }
					: { type: 'project', id: project.id, name: project.name },
			project_id: action.startsWith('account') ? null : project.id,
			ip: actor.type === 'system' ? null : `36.72.${i % 200}.${(i * 13) % 250}`,
			metadata:
				action === 'member.role_changed'
					? { from: 'viewer', to: 'developer' }
					: action === 'variable.set' && actor.type === 'token' && i % 3 === 1
						? {
								reason: 'Update the SMTP password after the provider rotated credentials.',
								agent: 'claude-code/2.1',
								prompt:
									'The mail provider rotated our SMTP password. Put the new one in production.'
							}
						: {}
		});
	}
	seedFleet(db, ownerActor);
	seedDemoDatabases(db, ownerActor);
	seedDemoCompute(db);
	seedDemoPillars(db);
	seedDemoWebhooks(db);
	seedDemoSandboxes(db, prodOf('Storefront').env, {
		owner: { type: 'account', id: owner.id, name: owner.name },
		agent: { type: 'token', id: agentToken.id, name: agentToken.name }
	});
	seedDemoLedgers(db);
	seedPlatformDemo(db, ws.id);
	db.audit.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
	return db;
}

/**
 * The hosted edition (./cloud): the demo's people and workspace with nobody signed in and no
 * operator among them, and a second workspace of Rani's that still waits for its first payment.
 */
export function cloudDb(): MockDb {
	const db = demoDb();
	const owner = db.accounts[0];
	db.current_session = null;
	db.operators = [];
	const created = Date.now() - 3 * HOUR;
	const ws: MockWorkspace = {
		id: uuid(created),
		name: 'Kopi Senja',
		slug: 'kopi-senja',
		created_at: new Date(created).toISOString(),
		currency: 'IDR'
	};
	db.workspaces.push(ws);
	db.memberships.push({
		workspace_id: ws.id,
		account_id: owner.id,
		role: 'owner',
		joined_at: ws.created_at
	});
	db.cloud = {
		links: [],
		// The demo's workspace is on Pro: its first payment is long in.
		paid: [db.workspaces[0].id],
		unpaid: {
			[ws.id]: {
				plan: 'pro',
				created_at: created,
				checkout: newCheckout(
					'creation',
					'pro',
					db.platform?.plans.find((p) => p.plan === 'pro')?.prices.IDR ?? 60_000,
					'IDR',
					created
				)
			}
		}
	};
	return db;
}

/** A small fleet: healthy pools, a cordoned server, one that went silent, one stuck workload. */
function seedFleet(db: MockDb, operator: Actor): void {
	const now = Date.now();
	const servers: [Pool, number][] = [
		['system', 40],
		['system', 40],
		['edge', 35],
		['compute', 30],
		['compute', 30],
		['compute', 12],
		['db-free', 20],
		['builder', 8],
		// Iteration 3: a second free database server and one for paid databases.
		['db-free', 18],
		['db-paid', 18]
	];
	for (const [pool, days] of servers) addNode(db, pool, now - days * DAY, 'ready');
	const byName = (hostname: string) => db.nodes.find((n) => n.hostname === hostname)!;
	byName('compute-3').status = 'cordoned';
	setNodeState(db, 'builder-1', 'down');
	byName('builder-1').last_report_at = iso(47 * MIN);

	const spec = (image: string, cpu: number, mib: number, extra: Partial<ContainerSpec> = {}) =>
		({
			image,
			command: null,
			args: null,
			env: {},
			resources: { cpu_millis: cpu, memory_bytes: mib * 1024 * 1024 },
			ports: [],
			sandbox: 'runc',
			identity: null,
			network: 'bridge',
			health: null,
			...extra
		}) satisfies ContainerSpec;
	const workloads: [string, Pool, number, ContainerSpec][] = [
		[
			'control-plane',
			'system',
			2,
			spec('ghcr.io/oxarium/control:0.2.0', 500, 512, {
				ports: [{ name: 'https', container_port: 8443, protocol: 'tcp' }],
				health: {
					http_path: '/readyz',
					port: 8443,
					interval_s: 10,
					timeout_s: 2,
					failure_threshold: 3
				},
				env: { LOG_LEVEL: 'info' }
			})
		],
		['registry', 'system', 1, spec('registry:3', 250, 256)],
		[
			'ingress',
			'edge',
			2,
			spec('ghcr.io/oxarium/ingress:0.2.0', 500, 256, {
				ports: [
					{ name: 'http', container_port: 80, protocol: 'tcp' },
					{ name: 'https', container_port: 443, protocol: 'tcp' }
				]
			})
		],
		['metrics', 'compute', 2, spec('prom/prometheus:v3.5.0', 500, 1024)],
		['postgres-free', 'db-free', 1, spec('postgres:18', 1000, 2048, { sandbox: 'gvisor' })]
	];
	for (const [index, [name, pool, replicas, workloadSpec]] of workloads.entries()) {
		const at = now - (30 - index) * DAY;
		newWorkload(db, { name, pool, replicas, spec: workloadSpec }, at);
		db.audit.push({
			id: uuid(at),
			workspace_id: null,
			occurred_at: new Date(at).toISOString(),
			actor: operator,
			action: 'workload.created',
			resource: { type: 'workload', id: null, name },
			project_id: null,
			ip: '36.72.14.201',
			metadata: { pool, replicas }
		});
	}
	for (const node of db.nodes) {
		db.audit.push({
			id: uuid(Date.parse(node.joined_at)),
			workspace_id: null,
			occurred_at: node.joined_at,
			actor: { type: 'system', id: null, name: 'System' },
			action: 'node.joined',
			resource: { type: 'node', id: node.id, name: node.hostname },
			project_id: null,
			ip: null,
			metadata: { pool: node.pool }
		});
	}
	db.audit.push({
		id: uuid(now - 12 * DAY + HOUR),
		workspace_id: null,
		occurred_at: iso(12 * DAY - HOUR),
		actor: operator,
		action: 'node.cordoned',
		resource: { type: 'node', id: byName('compute-3').id, name: 'compute-3' },
		project_id: null,
		ip: '36.72.14.201',
		metadata: { reason: 'Disk errors in dmesg; keep new work off until the drive is replaced.' }
	});
	settle(db, now);
	// One unused join command, as if someone started adding a server and stepped away.
	const { token } = createJoinToken(db, 'compute', 15, operator, now - 4 * MIN);
	token.join_at = null;
}
