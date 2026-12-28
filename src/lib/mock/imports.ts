/**
 * Imports from Supabase and Vercel (contract/migration.md), simulated: an import walks queued →
 * importing → verifying → ready in about 5 s, the cutover waits for its `migration.cutover`
 * approval and then writes production in about 4 s.
 *
 * Like the server, the mock never keeps a secret: it reads what it needs from the connection
 * string and the token while the request is answered (which scenario to play) and stores only
 * that. Scenarios, chosen by what is typed:
 * - host containing `unreachable` → fails with `source_unreachable`; password `wrong` →
 *   `source_auth_failed`; database `broken` → `internal`;
 * - database `rows_mismatch` → ready, but the verification failed (a row count differs);
 * - database `interrupted` → the first cutover attempt comes back `ready` with `interrupted`;
 * - database `api_off` → the project's Data API is off, so no rule comes along;
 * - database `host_taken` → another project has the source's name, so the app needs its line;
 * - database `too_many_tables` → `target_too_small`;
 * - Vercel token starting with `refused` → answered `201` already `failed`
 *   (`vercel_unauthorized`), project `missing` → `vercel_not_found`.
 *
 * `sessionStorage['oxarium-mock-import-expiry-s']` sets how long a ready import waits for its
 * cutover before it expires (default 7 days).
 */
import type { ApprovalAction } from '#lib/api/types.js';
import type { Import, ImportErrorCode, ImportReport } from '#lib/features/imports/api.js';
import {
	DAY,
	actorOf,
	approvalView,
	audit,
	changeReason,
	empty,
	fail,
	json,
	now,
	paginate,
	projectById,
	requireRole,
	type Ctx,
	type Handler
} from './context';
import { uuid, type MockApproval, type MockDb } from './db';

type Scenario = {
	fail?: ImportErrorCode;
	mismatch?: boolean;
	interrupt?: boolean;
	apiOff?: boolean;
	hostTaken?: boolean;
};

type MockImport = Import & {
	/** Server-side only: never in a response. */
	sim: {
		workspace_id: string;
		started: number;
		ready_at?: number;
		cutover_at?: number;
		attempts: number;
		/** The users' sessions come along: what the last cutover was asked with. */
		sessions: boolean;
		scenario: Scenario;
		/** Staged production values from Vercel (keys only: the mock has no real values). */
		staged: string[];
	};
};

type Store = MockDb & { imports?: MockImport[] };

const SEC = 1000;
const ENDED = new Set(['completed', 'failed', 'canceled', 'expired']);

const importsOf = (db: MockDb) => ((db as Store).imports ??= []);

function view(item: MockImport): Import {
	const { sim: _sim, ...rest } = item;
	void _sim;
	return structuredClone(rest);
}

function expiryMs(): number {
	const seconds =
		typeof sessionStorage === 'undefined'
			? NaN
			: Number(sessionStorage.getItem('oxarium-mock-import-expiry-s') ?? '');
	return Number.isFinite(seconds) && seconds > 0 ? seconds * SEC : 7 * DAY;
}

// ------------------------------------------------------------------ report fixtures

type Rls = NonNullable<NonNullable<ImportReport['database']>['rls']>;

/** What visitors reach and what not: with the Data API off nothing came, so all of it is closed. */
function rulesReport(apiOff: boolean): Rls {
	const policy = (
		table: string,
		name: string,
		command: string,
		using: string,
		status: 'created' | 'failed',
		error?: string
	): NonNullable<Rls['policies']>[number] => ({
		schema: 'public',
		table,
		name,
		command,
		permissive: true,
		roles: ['authenticated'],
		using,
		with_check: command === 'UPDATE' ? using : null,
		...(apiOff ? {} : { status, ...(error ? { error } : {}) })
	});
	const policies = [
		policy(
			'profiles',
			'Profiles are visible to their owner',
			'SELECT',
			'(auth.uid() = id)',
			'created'
		),
		policy('profiles', 'Owners update their profile', 'UPDATE', '(auth.uid() = id)', 'created'),
		policy(
			'orders',
			'Customers read their orders',
			'SELECT',
			'(auth.uid() = customer_id)',
			'created'
		),
		policy(
			'coupons',
			'Members read coupons',
			'SELECT',
			"storage.is_member(auth.uid(), 'coupons')",
			'failed',
			'schema "storage" does not exist'
		)
	];
	const both = { anon: ['select' as const], authenticated: ['select' as const] };
	const only = { anon: [], authenticated: ['select' as const] };
	const table = { schema: 'public', kind: 'table' as const };
	const rlsOff = 'ALTER TABLE public.products ENABLE ROW LEVEL SECURITY';
	const common = {
		exposed: ['public'],
		tables: ['public.profiles', 'public.orders', 'public.coupons'],
		forced: [],
		policies,
		schemas_closed: ['reports']
	};
	const search = {
		schema: 'public',
		name: 'search_products',
		signature: 'text',
		state: 'off' as const,
		reason: 'not_switched_on' as const,
		security_definer: false,
		used_by: [],
		open_with: apiOff
			? null
			: 'GRANT EXECUTE ON FUNCTION public.search_products(text) TO anon, authenticated'
	};
	if (apiOff)
		return {
			...common,
			lost: { tables: 4, functions: 1, server: 0 },
			carried: false,
			policy_counts: { total: 4, created: 0, failed: 0, not_needed: 0 },
			closed: [
				{ ...table, ...both, name: 'products', reason: 'rls_off', open_with: null },
				...['coupons', 'orders', 'profiles'].map((name) => ({
					...table,
					...only,
					name,
					reason: 'api_off' as const,
					open_with: null
				}))
			],
			waiting: [],
			functions: [search],
			server: []
		};
	return {
		...common,
		lost: { tables: 3, functions: 2, server: 1 },
		carried: true,
		policy_counts: { total: 4, created: 3, failed: 1, not_needed: 0 },
		closed: [
			{ ...table, ...both, name: 'products', reason: 'rls_off', open_with: rlsOff },
			{ ...table, ...only, name: 'coupons', reason: 'policy_failed', open_with: null }
		],
		waiting: [{ schema: 'public', name: 'orders', needs: ['public.is_staff(uuid)'] }],
		functions: [
			{
				schema: 'public',
				name: 'is_staff',
				signature: 'uuid',
				state: 'off',
				reason: 'search_path_not_fixed',
				security_definer: true,
				used_by: ['public.orders'],
				open_with: null
			},
			search
		],
		server: [
			{
				name: 'public.sales_by_month',
				kind: 'materialized_view',
				reason: 'kind_not_supported',
				privileges: ['select']
			}
		]
	};
}

function databaseReport(scenario: Scenario): NonNullable<ImportReport['database']> {
	const { mismatch, apiOff } = scenario;
	const tables = [
		['profiles', 118],
		['products', 1_240],
		['orders', 8_312],
		['order_items', 21_007],
		['coupons', 42]
	] as const;
	return {
		schemas: ['public'],
		tables: tables.map(([name, rows]) => ({
			schema: 'public',
			name,
			status: 'imported' as const,
			rows_read: rows,
			rows_written: mismatch && name === 'orders' ? rows - 3 : rows,
			error: null
		})),
		objects: {
			enums: 2,
			sequences: 3,
			functions: 4,
			views: 1,
			constraints: 11,
			indexes: 9,
			triggers: 2,
			defaults: 14
		},
		extensions: [
			{ name: 'plpgsql', version: '1.0', status: 'builtin', supabase: false },
			{ name: 'pgcrypto', version: '1.3', status: 'installed', supabase: false },
			{ name: 'uuid-ossp', version: '1.1', status: 'not_allowed', supabase: false },
			{ name: 'pg_graphql', version: '1.5.7', status: 'not_allowed', supabase: true },
			{ name: 'pg_stat_statements', version: '1.10', status: 'installed', supabase: false }
		],
		rls: rulesReport(Boolean(apiOff)),
		...(apiOff
			? {}
			: {
					time_limits: [
						{ kind: 'role', name: 'anon', source_ms: 15_000, here_ms: 3_000 },
						{ kind: 'function', name: 'public.sales_report()', source_ms: 120_000, here_ms: 60_000 }
					]
				}),
		roles: [
			{ source: 'authenticated', mapped_to: apiOff ? 'app' : 'authenticated', grants: 12 },
			{ source: 'anon', mapped_to: apiOff ? 'app' : 'anon', grants: 4 },
			{ source: 'service_role', mapped_to: apiOff ? 'app' : 'service_role', grants: 18 }
		],
		unmet: [
			{
				kind: 'auth_trigger',
				name: 'on_auth_user_created',
				calls: 'public.handle_new_user()',
				names: ['auth.users']
			},
			{ kind: 'function', name: 'public.my_avatar()', names: ['storage.objects'] },
			...(apiOff
				? []
				: [
						{
							kind: 'realtime_off' as const,
							name: 'supabase_realtime',
							names: ['public.orders']
						}
					])
		],
		skipped: [
			{ kind: 'storage', name: 'avatars', reason: '214 objects: there is no object storage here' },
			{ kind: 'cron_job', name: 'nightly-cleanup', reason: 'pg_cron jobs are not carried over' }
		],
		failed: [
			{
				kind: 'function',
				name: 'public.new_uuid()',
				error: 'function uuid_generate_v4() does not exist'
			},
			{
				kind: 'foreign_key',
				name: 'profiles_id_fkey',
				error: 'references auth.users, which is not restored'
			}
		],
		truncated: false,
		restored: false
	};
}

const authReport = (hostTaken: boolean): NonNullable<ImportReport['auth']> => ({
	users: 124,
	importable: 120,
	with_password: 108,
	providers: { email: 108, google: 9, github: 5, 'custom:okta': 2 },
	logins: { google: 9, github: 5 },
	unsupported_providers: { 'custom:okta': 2 },
	skipped: { deleted: 1, duplicate_email: 2 },
	not_imported: 3,
	existing: 0,
	address_taken: 1,
	taken_addresses: ['rani@example.com'],
	unsupported_hash: 2,
	unconfirmed: 4,
	with_second_step: 14,
	second_step_left: 1,
	factors_left: 2,
	with_passkey: 3,
	api_host: {
		label: 'abcdefghijklmnopqrst',
		url: 'https://abcdefghijklmnopqrst.api.example.com',
		state: hostTaken ? 'taken' : 'free'
	},
	providers_to_set_up: [
		{ provider: 'github', callback: 'https://acme.auth.example.com/signin/github/callback' }
	],
	sessions: { users: 96, importable: 140, left: { older: 2 }, unread: false }
});

function vercelReport(project: string): NonNullable<ImportReport['vercel']> {
	const v = (key: string, targets: string[], status: string[]) =>
		({ key, targets, status }) as const;
	return {
		project: {
			id: 'prj_mock',
			name: project,
			framework: 'nextjs',
			build_command: 'next build',
			output_directory: null,
			root_directory: null,
			install_command: null
		} as never,
		service: {
			status: 'created',
			id: uuid(),
			config: { builder: 'nextjs' },
			left_out: []
		} as never,
		variables: [
			v('STRIPE_SECRET_KEY', ['preview', 'production'], ['preview', 'staged']),
			v('NEXT_PUBLIC_SITE_URL', ['preview', 'production'], ['preview', 'staged']),
			v('RESEND_API_KEY', ['production'], ['staged']),
			v('SENTRY_AUTH_TOKEN', ['production'], ['unreadable']),
			v('DATABASE_URL', ['preview', 'production'], ['managed']),
			v('VERCEL_URL', ['production'], ['platform']),
			v('DEBUG_SQL', ['development'], ['development_only'])
		] as never,
		domains: [
			{ name: 'shop.example.com', redirect: null, status: 'staged' },
			{ name: 'www.shop.example.com', redirect: 'shop.example.com', status: 'staged' },
			{ name: `${project}.vercel.app`, redirect: null, status: 'platform' }
		] as never
	};
}

function longer(limits: NonNullable<NonNullable<ImportReport['database']>['time_limits']>): string {
	const each = limits.map(
		(l) =>
			`${l.name} ${l.source_ms ? `${l.source_ms / 1000} s` : 'no limit'} (here ${l.here_ms / 1000} s)`
	);
	return `a request may take longer at the source: ${each.join(', ')}`;
}

function verification(report: ImportReport): NonNullable<ImportReport['verification']> {
	const checks: NonNullable<NonNullable<ImportReport['verification']>['checks']> = [];
	const db = report.database;
	if (db) {
		const tables = db.tables ?? [];
		const off = tables.filter((t) => t.rows_read !== t.rows_written);
		const rows = tables.reduce((sum, t) => sum + (t.rows_written ?? 0), 0);
		// The server's order: what visitors lose comes first.
		const lost = db.rls?.lost;
		const counts = db.rls?.policy_counts;
		const closed = `${lost?.tables} tables and ${lost?.functions} functions that visitors reached at the source are closed here`;
		checks.push(
			{
				name: 'rls',
				status: 'warning',
				detail: db.rls?.carried
					? `${closed}; closed to the app's own server: ${lost?.server}; ${counts?.created} of ${counts?.total} policies`
					: `${closed}. The project's Data API is off, so ${counts?.total} policies and row level security did not come: switch it on, then import again`
			},
			...(db.time_limits?.length
				? [
						{
							name: 'time_limits' as const,
							status: 'warning' as const,
							detail: longer(db.time_limits)
						}
					]
				: []),
			off.length
				? {
						name: 'rows',
						status: 'failed',
						detail: `${off.map((t) => `${t.schema}.${t.name}`).join(', ')}: row count differs`
					}
				: { name: 'rows', status: 'passed', detail: `${tables.length} tables, ${rows} rows` },
			{
				name: 'objects',
				status: db.failed?.length ? 'warning' : 'passed',
				detail: `${db.failed?.length ?? 0} statements failed`
			},
			{ name: 'extensions', status: 'warning', detail: 'uuid-ossp, pg_graphql not allowed' }
		);
	}
	if (report.auth) {
		const { users, importable, with_password, sessions } = report.auth;
		checks.push(
			{
				name: 'users',
				status: 'warning',
				detail: `${importable} of ${users} users, ${with_password} with a password. skipped: duplicate_email 2. 3 do not come: rows of the project that name them belong to nobody afterwards (auth.uid()). 3 have passkeys, which are bound to the source's domain and do not come along.`
			},
			{
				name: 'sessions',
				status: 'warning',
				detail: `${sessions?.importable} sessions of ${sessions?.users} users come along, and each opens once with the refresh token that the browser has. 2 stay behind that nobody used since the source has sessions (August 2022). Whoever has a second step passes it once more. What the source's dashboard sets for sessions (a time box, an end without use, one session for each user) is not known here and does not go on.`
			}
		);
	}
	if (report.vercel) {
		checks.push(
			{ name: 'variables', status: 'warning', detail: '3 imported, 1 unreadable' },
			{ name: 'domains', status: 'passed', detail: '2 staged' }
		);
	}
	return { passed: !checks.some((c) => c.status === 'failed'), checks };
}

// ------------------------------------------------------------------ simulation

function finish(item: MockImport, state: Import['state'], at = Date.now()): void {
	item.state = state;
	item.updated_at = new Date(at).toISOString();
	if (ENDED.has(state)) {
		item.finished_at = item.updated_at;
		item.expires_at = null;
	}
}

function failImport(item: MockImport, code: ImportErrorCode, message: string, at: number): void {
	item.error = { code, message };
	finish(item, 'failed', at);
}

function fileApproval(db: MockDb, item: MockImport, ctx: Ctx | null): MockApproval | null {
	const project = db.projects.find((p) => p.id === item.project_id);
	const prod = db.environments.find(
		(e) => e.project_id === item.project_id && e.kind === 'production'
	);
	if (!project || !prod) return null;
	const report = item.report;
	const parts: string[] = [];
	if (report.database) {
		const rows = (report.database.tables ?? []).reduce((s, t) => s + (t.rows_written ?? 0), 0);
		parts.push(
			`restore ${(report.database.tables ?? []).length} tables (${rows} rows) into production`
		);
	}
	if (report.auth) {
		const { importable, sessions } = report.auth;
		parts.push(
			`import ${importable} users ${item.sim.sessions ? `with ${sessions?.importable} sessions` : 'without their sessions'}`
		);
		if (item.sim.sessions && sessions?.importable)
			parts.push('keep the sealed connection to the source for up to 24 hours for these sessions');
	}
	if (report.vercel)
		parts.push(
			`${item.sim.staged.length} variables, ${(report.vercel.domains ?? []).filter((d) => d.status === 'staged').length} domains`
		);
	const approval: MockApproval = {
		id: uuid(),
		workspace_id: project.workspace_id,
		status: 'pending',
		action: 'migration.cutover' as ApprovalAction,
		resource: {
			project_id: project.id,
			project_name: project.name,
			environment_id: prod.id,
			environment_name: prod.name,
			environment_kind: 'production',
			key: null,
			detail: `Import cutover: ${parts.join(', ')}`
		},
		requested_by: ctx?.principal ? actorOf(ctx.principal) : item.created_by,
		requested_at: now(),
		expires_at: new Date(Date.now() + 7 * DAY).toISOString(),
		decided_by: null,
		decided_at: null,
		note: null,
		value: null,
		reason: ctx ? changeReason(ctx) : null
	};
	db.approvals.unshift(approval);
	item.approval_id = approval.id;
	return approval;
}

function authEnabled(db: MockDb, workspaceId: string): boolean {
	return db.workspace_auth?.[workspaceId]?.enabled ?? true;
}

/** Writes what the cutover writes that the mock can show: the staged production variables. */
function writeProduction(db: MockDb, item: MockImport): void {
	const prod = db.environments.find(
		(e) => e.project_id === item.project_id && e.kind === 'production'
	);
	if (!prod) return;
	for (const key of item.sim.staged) {
		const existing = db.variables.find((v) => v.environment_id === prod.id && v.key === key);
		if (existing?.managed) continue;
		if (existing) existing.updated_at = now();
		else
			db.variables.push({
				environment_id: prod.id,
				key,
				value: `imported-${key.toLowerCase()}`,
				managed: false,
				updated_at: now(),
				updated_by: item.created_by
			});
	}
}

/** Moves every import along its timeline; runs before each imports request. */
export function tickImports(db: MockDb): void {
	const t = Date.now();
	for (const item of importsOf(db)) {
		if (ENDED.has(item.state)) continue;
		const s = item.sim;
		const age = t - s.started;
		if (item.state === 'queued' && age >= 1 * SEC) finish(item, 'importing', s.started + SEC);
		if (item.state === 'importing') {
			if (s.scenario.fail && age >= 2 * SEC) {
				const messages: Partial<Record<ImportErrorCode, string>> = {
					source_unreachable: 'No connection to the source within 10 s.',
					source_auth_failed: 'The source refused the password for user "postgres".',
					target_too_small:
						'A restore is one transaction, and with 1520 tables and what belongs to them this one needs 9120 locks: more than the target database has room for. Delete at the source what the app does not use, then import again.',
					internal: 'An internal error stopped the import.'
				};
				failImport(item, s.scenario.fail, messages[s.scenario.fail] ?? '', s.started + 2 * SEC);
				continue;
			}
			if (item.sources.includes('supabase') && !item.report.database && age >= 1.5 * SEC)
				item.report.database = databaseReport(s.scenario);
			if (age >= 3.5 * SEC) {
				if (item.report.database) item.report.database.restored = true;
				finish(item, 'verifying', s.started + 3.5 * SEC);
			}
		}
		if (item.state === 'verifying' && age >= 5 * SEC) {
			item.report.verification = verification(item.report);
			s.ready_at = s.started + 5 * SEC;
			item.expires_at = new Date(s.ready_at + expiryMs()).toISOString();
			finish(item, 'ready', s.ready_at);
			if (item.request_cutover && item.report.verification.passed) {
				if ((item.report.auth?.importable ?? 0) > 0 && !authEnabled(db, s.workspace_id)) {
					item.error = {
						code: 'auth_disabled',
						message: 'Turn on end-user sign-in for the workspace before the users can be imported.'
					};
				} else if (fileApproval(db, item, null)) finish(item, 'awaiting_approval', s.ready_at);
			}
		}
		if (item.state === 'awaiting_approval') {
			const approval = db.approvals.find((a) => a.id === item.approval_id);
			const status = approval ? approvalView(approval).status : 'expired';
			if (status === 'approved') {
				s.cutover_at = Date.parse(approval?.decided_at ?? now());
				item.error = null;
				finish(item, 'cutover_queued', s.cutover_at);
			} else if (status !== 'pending') finish(item, 'ready');
		}
		if ((item.state === 'ready' || item.state === 'awaiting_approval') && item.expires_at) {
			if (Date.parse(item.expires_at) <= t) {
				const approval = db.approvals.find(
					(a) => a.id === item.approval_id && a.status === 'pending'
				);
				if (approval) approval.status = 'expired';
				finish(item, 'expired');
				continue;
			}
		}
		const since = t - (s.cutover_at ?? t);
		if (item.state === 'cutover_queued' && since >= 1 * SEC)
			finish(item, 'cutting_over', (s.cutover_at ?? t) + SEC);
		if (item.state === 'cutting_over' && since >= 4 * SEC) {
			s.attempts += 1;
			if (s.scenario.interrupt && s.attempts === 1) {
				item.error = { code: 'interrupted', message: 'Three workers stopped before finishing.' };
				finish(item, 'ready');
				continue;
			}
			const report = item.report;
			const cut: Record<string, unknown> = { ...(report.cutover ?? {}) };
			if (report.database) {
				const tables = report.database.tables ?? [];
				cut.database = {
					database_id: uuid(),
					tables: tables.length,
					rows: tables.reduce((sum, x) => sum + (x.rows_written ?? 0), 0),
					failed: report.database.failed?.length ?? 0
				};
			}
			if (report.auth)
				cut.users = {
					users: report.auth.importable,
					inserted: (report.auth.importable ?? 0) - 2,
					existing: 2,
					with_password: report.auth.with_password
				};
			if (report.auth?.sessions && s.sessions)
				cut.sessions = {
					wanted: true,
					users: report.auth.sessions.users,
					written: report.auth.sessions.importable,
					left: report.auth.sessions.left,
					looks: {
						source_kept_until: new Date(t + DAY).toISOString(),
						source_erased_at: null,
						ended_by: null,
						silent_since: null,
						renewed: 0,
						ended: 0
					}
				};
			else if (report.auth) cut.sessions = { wanted: false, users: 0, written: 0, left: {} };
			if (report.vercel) {
				writeProduction(db, item);
				cut.variables = { written: s.staged, managed: [] };
				cut.domains = {
					added: (report.vercel.domains ?? [])
						.filter((d) => d.status === 'staged')
						.map((d) => d.name)
				};
				for (const d of report.vercel.domains ?? []) if (d.status === 'staged') d.status = 'added';
			}
			// Named only while they may still be deleted before a cutover.
			if (report.auth) delete report.auth.taken_addresses;
			report.cutover = cut;
			item.error = null;
			finish(item, 'completed');
		}
	}
}

// ------------------------------------------------------------------ requests

/** What to play, read from the source while the request is answered; the secret is not kept. */
function scenarioOf(url: string | null, vercel: { token: string; project: string } | null) {
	const scenario: Scenario = {};
	if (vercel?.token.startsWith('refused')) scenario.fail = 'vercel_unauthorized';
	else if (vercel?.project === 'missing') scenario.fail = 'vercel_not_found';
	if (url && !scenario.fail) {
		const parsed = /^postgres(?:ql)?:\/\/([^:@/]*):([^@/]*)@([^/:?]+)(?::\d+)?(?:\/([^?]*))?/.exec(
			url
		);
		const [, , password, host = '', database = 'postgres'] = parsed ?? [];
		if (host.includes('unreachable')) scenario.fail = 'source_unreachable';
		else if (password === 'wrong') scenario.fail = 'source_auth_failed';
		else if (database === 'broken') scenario.fail = 'internal';
		else if (database === 'rows_mismatch') scenario.mismatch = true;
		else if (database === 'interrupted') scenario.interrupt = true;
		else if (database === 'api_off') scenario.apiOff = true;
		else if (database === 'host_taken') scenario.hostTaken = true;
		else if (database === 'too_many_tables') scenario.fail = 'target_too_small';
	}
	return scenario;
}

const NAME = /^[A-Za-z0-9._-]+$/;

function parseRequest(body: Record<string, unknown>) {
	const supabase = body.supabase as Record<string, unknown> | undefined;
	const vercel = body.vercel as Record<string, unknown> | undefined;
	const errors: { field: string; code: string }[] = [];
	if (!supabase && !vercel) errors.push({ field: 'supabase', code: 'required' });
	let url: string | null = null;
	if (supabase) {
		url = typeof supabase.database_url === 'string' ? supabase.database_url : '';
		const parsed = /^postgres(?:ql)?:\/\/[^:@/]+:[^@/]+@([^/:?]+)/.exec(url);
		const mode = /[?&]sslmode=([^&]*)/.exec(url)?.[1];
		if (!url) errors.push({ field: 'supabase.database_url', code: 'required' });
		else if (url.length > 2000) errors.push({ field: 'supabase.database_url', code: 'too_long' });
		else if (!parsed) errors.push({ field: 'supabase.database_url', code: 'invalid_format' });
		else if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(parsed[1] ?? ''))
			errors.push({ field: 'supabase.database_url', code: 'blocked_address' });
		else if (mode === 'disable')
			errors.push({ field: 'supabase.database_url', code: 'tls_required' });
	}
	let target: { token: string; project: string } | null = null;
	if (vercel) {
		const token = typeof vercel.token === 'string' ? vercel.token : '';
		const project = typeof vercel.project === 'string' ? vercel.project : '';
		if (token.length < 8 || token.length > 256 || !NAME.test(token))
			errors.push({ field: 'vercel.token', code: token ? 'invalid_format' : 'required' });
		if (!project || project.length > 100 || !NAME.test(project))
			errors.push({ field: 'vercel.project', code: project ? 'invalid_format' : 'required' });
		target = { token, project };
	}
	if (errors.length) fail(422, 'validation_failed', errors);
	return { url, vercel: target, project: target?.project ?? null };
}

function importOr404(ctx: Ctx): { item: MockImport; workspaceId: string } {
	const item = importsOf(ctx.db).find((i) => i.id === ctx.params.id);
	if (!item) return fail(404, 'not_found');
	const project = projectById(ctx, item.project_id);
	return { item, workspaceId: project.workspace_id };
}

const resource = (item: MockImport) => ({ type: 'import', id: item.id, name: 'import' });

export const importRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/projects/:project/imports',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			tickImports(ctx.db);
			const items = importsOf(ctx.db)
				.filter((i) => i.project_id === project.id)
				.sort((a, b) => b.created_at.localeCompare(a.created_at))
				.map(view);
			return json(200, paginate(ctx, items));
		}
	],
	[
		'POST',
		'/v1/projects/:project/imports',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			requireRole(ctx, project.workspace_id, 'developer');
			tickImports(ctx.db);
			const request = parseRequest(ctx.body);
			if (importsOf(ctx.db).some((i) => i.project_id === project.id && !ENDED.has(i.state)))
				fail(409, 'import_in_progress');
			const scenario = scenarioOf(request.url, request.vercel);
			const sources = [
				...(request.url !== null ? ['supabase' as const] : []),
				...(request.vercel ? ['vercel' as const] : [])
			];
			const actor = actorOf(ctx.principal!);
			const at = now();
			const item: MockImport = {
				id: uuid(),
				project_id: project.id,
				preview_environment_id: null,
				sources,
				state: 'queued',
				request_cutover: ctx.body.request_cutover === true,
				approval_id: null,
				error: null,
				report: {},
				created_by: actor,
				created_at: at,
				updated_at: at,
				finished_at: null,
				expires_at: null,
				sim: {
					workspace_id: project.workspace_id,
					started: Date.now(),
					attempts: 0,
					sessions: true,
					scenario,
					staged: []
				}
			};
			importsOf(ctx.db).push(item);
			// Vercel is read inside this request; when it refuses, nothing is created or kept.
			if (scenario.fail === 'vercel_unauthorized' || scenario.fail === 'vercel_not_found') {
				failImport(
					item,
					scenario.fail,
					scenario.fail === 'vercel_unauthorized'
						? 'Vercel refused the token.'
						: 'Vercel has no such project.',
					Date.now()
				);
				return json(201, view(item));
			}
			const env = {
				id: uuid(),
				project_id: project.id,
				name: `import-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`,
				kind: 'preview' as const,
				created_at: at
			};
			ctx.db.environments.push(env);
			item.preview_environment_id = env.id;
			if (sources.includes('supabase')) item.report.auth = authReport(Boolean(scenario.hostTaken));
			if (request.vercel) {
				const report = vercelReport(request.vercel.project);
				item.report.vercel = report;
				for (const v of report.variables ?? []) {
					if (v.status?.includes('preview'))
						ctx.db.variables.push({
							environment_id: env.id,
							key: v.key ?? '',
							value: `imported-${(v.key ?? '').toLowerCase()}`,
							managed: false,
							updated_at: at,
							updated_by: actor
						});
				}
				item.sim.staged = (report.variables ?? [])
					.filter((v) => v.status?.includes('staged'))
					.map((v) => v.key ?? '');
			}
			audit(ctx, project.workspace_id, 'environment.created', {
				type: 'environment',
				id: env.id,
				name: env.name
			});
			audit(ctx, project.workspace_id, 'migration.import_started', resource(item), {
				project_id: project.id,
				metadata: {
					sources,
					preview_environment_id: env.id,
					request_cutover: item.request_cutover
				}
			});
			return json(201, view(item));
		}
	],
	[
		'GET',
		'/v1/imports/:id',
		(ctx) => {
			tickImports(ctx.db);
			return json(200, view(importOr404(ctx).item));
		}
	],
	[
		'POST',
		'/v1/imports/:id/cancel',
		(ctx) => {
			tickImports(ctx.db);
			const { item, workspaceId } = importOr404(ctx);
			requireRole(ctx, workspaceId, 'developer');
			if (!['queued', 'importing', 'verifying', 'ready', 'awaiting_approval'].includes(item.state))
				fail(409, 'conflict');
			const approval = ctx.db.approvals.find(
				(a) => a.id === item.approval_id && a.status === 'pending'
			);
			if (approval) {
				approval.status = 'rejected';
				approval.decided_at = now();
				approval.note = 'The import was canceled.';
			}
			finish(item, 'canceled');
			audit(ctx, workspaceId, 'migration.canceled', resource(item), {
				project_id: item.project_id
			});
			return json(200, view(item));
		}
	],
	[
		'POST',
		'/v1/imports/:id/cutover',
		(ctx) => {
			tickImports(ctx.db);
			const { item, workspaceId } = importOr404(ctx);
			requireRole(ctx, workspaceId, 'developer');
			if (item.state !== 'ready') fail(409, 'import_not_ready');
			if ((item.report.auth?.importable ?? 0) > 0 && !authEnabled(ctx.db, workspaceId))
				fail(409, 'auth_disabled');
			item.sim.sessions = ctx.body.sessions !== false;
			const approval = fileApproval(ctx.db, item, ctx);
			if (!approval) return fail(500, 'internal');
			finish(item, 'awaiting_approval');
			audit(ctx, workspaceId, 'approval.requested', resource(item), {
				project_id: item.project_id,
				metadata: { action: 'migration.cutover', detail: approval.resource.detail }
			});
			audit(ctx, workspaceId, 'migration.cutover_requested', resource(item), {
				project_id: item.project_id,
				metadata: { approval_id: approval.id }
			});
			return json(202, approvalView(approval));
		}
	],
	[
		'DELETE',
		'/v1/imports/:id/source',
		(ctx) => {
			tickImports(ctx.db);
			const { item, workspaceId } = importOr404(ctx);
			requireRole(ctx, workspaceId, 'developer');
			if (!ENDED.has(item.state)) fail(409, 'conflict');
			const looks = item.report.cutover?.sessions?.looks;
			if (looks?.source_kept_until) {
				Object.assign(looks, {
					source_kept_until: null,
					source_erased_at: now(),
					ended_by: 'admin'
				});
				audit(ctx, workspaceId, 'migration.source_erased', resource(item), {
					project_id: item.project_id,
					metadata: { ended_by: 'admin', renewed: looks.renewed, ended: looks.ended }
				});
			}
			return empty();
		}
	]
];
