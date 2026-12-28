/**
 * The project's Data API (`/rest/v1`), as the contract's `data-api` tag describes it: one switch for
 * the project, every environment; what each database's objects let `anon` and `authenticated` reach;
 * and findings with their fix. The objects follow the rules of the contract (a table needs row
 * level security, a view `security_invoker`, a function an `EXECUTE` grant of its own).
 */
import type { components } from '#lib/api/schema-draft.js';
import type { Actor, ApprovalAction, MetricsRange } from '#lib/api/types.js';
import {
	actorOf,
	approvalView,
	audit,
	changeReason,
	DAY,
	fail,
	json,
	now,
	projectById,
	requireRole,
	requireScope,
	validate,
	type Ctx,
	type Handler
} from './context';
import { trafficOf } from './data-api-metrics';
import { METRICS_STEP } from './database-metrics';
import { uuid, type MockApproval, type MockDatabase, type MockDb, type MockProject } from './db';
import { catalogFor, type ColumnType, type SampleSchema } from './catalog';
import { hosts } from './hosts';
import { projectRef } from './ref';

type S = components['schemas'];
type Policy = S['DataApiPolicy'];
export type DataApiSetting = S['DataApiSetting'];

export type MockDataApi = {
	enabled: boolean;
	enabled_at: string | null;
	enabled_by: S['Actor'] | null;
	schemas: string[];
	auto_rls: boolean;
	/** The app's own login and the console's table view skip RLS; null until somebody decided. */
	server_bypasses_rls: boolean | null;
	max_rows: number;
	anon_exact_count: boolean;
	/** Messages between browsers and changes of tables; missing in state from before it existed. */
	realtime?: boolean;
	/** Nobody joins a channel there that is not private. */
	realtime_private_only?: boolean;
	/** How long one request may take; a project that nobody has changed them for has none here. */
	anon_timeout_ms?: number;
	user_timeout_ms?: number;
	server_timeout_ms?: number;
};

/** What the database says about one of its tables beyond the sample catalog. */
export type MockTableSecurity = {
	rls: boolean;
	policies: Policy[];
	/** The project's own SQL took the grants away. */
	revoked?: boolean;
	/** The project's own SQL granted the API's roles on it although RLS is off. */
	granted?: boolean;
	security_invoker?: boolean;
	/** It is in the publication `supabase_realtime`. */
	realtime?: boolean;
	/** Columns with an index of their own, from the console's `create index`. */
	indexed?: string[];
};

/** A table made in the console's form (the sample catalog itself never changes). */
export type MockCreatedTable = {
	schema: string;
	name: string;
	columns: {
		name: string;
		type: string;
		nullable: boolean;
		primary_key: boolean;
		default: string | null;
	}[];
};

const READ_ALL: Policy = {
	name: 'everyone reads',
	command: 'select',
	permissive: true,
	roles: ['anon', 'authenticated'],
	using: 'true',
	check: null
};

/**
 * The demo's tables, as a project that has used the API for a while would have them: customers
 * see their own row, products are public, orders have RLS and no policy yet, events none at all.
 */
const DEMO: Record<string, MockTableSecurity> = {
	'public.customers': {
		rls: true,
		policies: [
			{
				name: 'own row',
				command: 'all',
				permissive: true,
				roles: ['authenticated'],
				using: '(user_id = auth.uid())',
				check: '(user_id = auth.uid())'
			}
		]
	},
	// Staff edit products by a role the user can write into their own metadata: a real error.
	'public.products': {
		rls: true,
		policies: [
			READ_ALL,
			{
				name: 'staff edit',
				command: 'update',
				permissive: true,
				roles: ['authenticated'],
				using: "((select auth.jwt()) -> 'user_metadata' ->> 'role') = 'staff'",
				check: null
			}
		]
	},
	'public.orders': { rls: true, policies: [] },
	'public.order_items': { rls: false, policies: [] },
	'public.events': { rls: false, policies: [], granted: true },
	'public.payments': { rls: true, policies: [], revoked: true }
};

export function dataApiOf(db: MockDb, projectId: string): MockDataApi {
	db.data_api ??= {};
	return (db.data_api[projectId] ??= {
		enabled: false,
		enabled_at: null,
		enabled_by: null,
		schemas: ['public'],
		auto_rls: true,
		server_bypasses_rls: null,
		max_rows: 1000,
		anon_exact_count: true
	});
}

const LIMITS = ['anon_timeout_ms', 'user_timeout_ms', 'server_timeout_ms'] as const;

/** Every setting by its name, as a change is compared and an agent's request is held. */
const settingOf = (api: MockDataApi): DataApiSetting => ({
	enabled: api.enabled,
	schemas: api.schemas,
	auto_rls: api.auto_rls,
	// State saved before the setting existed has none: undecided.
	server_bypasses_rls: api.server_bypasses_rls ?? null,
	max_rows: api.max_rows,
	anon_exact_count: api.anon_exact_count,
	realtime: api.realtime ?? false,
	realtime_private_only: api.realtime_private_only ?? false,
	anon_timeout_ms: api.anon_timeout_ms ?? 3000,
	user_timeout_ms: api.user_timeout_ms ?? 8000,
	server_timeout_ms: api.server_timeout_ms ?? 8000
});

/**
 * A project with many tables, for the pictures: sessionStorage['oxarium-mock-many-tables'] = '1'
 * adds these to `public`, open, without a policy and closed in turn.
 */
const MANY = [
	'accounts',
	'addresses',
	'api_keys',
	'audit_log',
	'banners',
	'brands',
	'carts',
	'cart_items',
	'categories',
	'comments',
	'coupons',
	'currencies',
	'deliveries',
	'discounts',
	'favorites',
	'gift_cards',
	'invoices',
	'invoice_lines',
	'messages',
	'newsletters',
	'notifications',
	'pages',
	'prices',
	'refunds',
	'returns',
	'reviews',
	'shipments',
	'stock',
	'stores',
	'subscriptions',
	'suppliers',
	'tags',
	'taxes',
	'wishlists'
];
/** Production's last change is not applied yet (`on` with a reason). */
const pendingChange = () =>
	typeof sessionStorage !== 'undefined' &&
	sessionStorage.getItem('oxarium-mock-data-api-pending') === '1';

const manyTables = () =>
	typeof sessionStorage !== 'undefined' &&
	sessionStorage.getItem('oxarium-mock-many-tables') === '1';

function manySecurity(key: string): MockTableSecurity | undefined {
	const i = MANY.findIndex((name) => `public.${name}` === key);
	if (i < 0) return undefined;
	return [
		{ rls: true, policies: [READ_ALL] },
		{ rls: true, policies: [] },
		{ rls: false, policies: [] }
	][i % 3];
}

function securityOf(database: MockDatabase, key: string): MockTableSecurity {
	database.table_security ??= {};
	return (database.table_security[key] ??= DEMO[key]
		? structuredClone(DEMO[key])
		: structuredClone(manySecurity(key) ?? { rls: false, policies: [] }));
}

/** The database's catalogue: the sample one and the tables made in the console's form. */
export function catalogWith(database: MockDatabase): SampleSchema[] {
	const created = [
		...(database.created_tables ?? []),
		...(manyTables()
			? MANY.map((name) => ({
					schema: 'public',
					name,
					columns: [{ name: 'id', type: 'uuid', nullable: false, primary_key: true, default: null }]
				}))
			: [])
	];
	if (created.length === 0) return catalogFor(database.catalog);
	return catalogFor(database.catalog).map((schema) => ({
		...schema,
		tables: [
			...schema.tables,
			...created
				.filter((t) => t.schema === schema.name)
				.map((t) => ({
					name: t.name,
					kind: 'table' as const,
					rows: 0,
					row: () => [],
					size_bytes: 16_384,
					columns: t.columns.map((c) => ({ ...c, type: c.type as ColumnType }))
				}))
		]
	}));
}

/** The project's ref, as the server names its API host and its publishable key. */
function refOf(db: MockDb, projectId: string): string {
	const project = db.projects.find((p) => p.id === projectId);
	return project ? projectRef(project) : projectId.replace(/-/g, '').slice(0, 10);
}

/** The address of the project's API host: production at its root, a preview under `/preview/<name>`. */
function apiHost(db: MockDb, projectId: string): string {
	return `https://${refOf(db, projectId)}.${hosts.api}`;
}

function view(db: MockDb, projectId: string): S['DataApi'] {
	const api = dataApiOf(db, projectId);
	const preparing = api.enabled_at ? Date.now() - Date.parse(api.enabled_at) < 3000 : false;
	const setting = settingOf(api);
	// The released server has no time limits yet, and says nothing about them.
	if (db.installed) for (const field of LIMITS) delete (setting as Partial<DataApiSetting>)[field];
	return {
		project_id: projectId,
		...setting,
		enabled_at: api.enabled_at,
		enabled_by: api.enabled_by,
		publishable_key: refOf(db, projectId),
		environments: db.environments
			.filter((env) => env.project_id === projectId)
			.sort((a, b) => (a.kind === 'production' ? -1 : b.kind === 'production' ? 1 : 0))
			.map((env) => {
				const database = db.databases.find(
					(d) => d.environment_id === env.id && d.status !== 'deleting'
				);
				const url = api.enabled
					? env.kind === 'production'
						? apiHost(db, projectId)
						: `${apiHost(db, projectId)}/preview/${env.name}`
					: null;
				return {
					environment_id: env.id,
					name: env.name,
					kind: env.kind,
					database_id: database?.id ?? null,
					url: database ? url : null,
					state: !database ? 'no_database' : !api.enabled ? 'off' : preparing ? 'preparing' : 'on',
					state_reason:
						database && api.enabled && !preparing && env.kind === 'production' && pendingChange()
							? 'The last change is not applied yet: the database did not answer. It is tried again every minute.'
							: null
				};
			})
	};
}

/**
 * Every object of the exposed schemas and what it lets the API's two roles do. `enabled`: the
 * API is on. While it is off a grant on a table without RLS counts as closed: switching on takes
 * such a grant back. The demo's `granted` stands for the app's own SQL granting it again since.
 */
export function objectsOf(
	database: MockDatabase,
	schemas: string[],
	enabled: boolean
): S['DataApiObject'][] {
	const out: S['DataApiObject'][] = [];
	const tables = catalogWith(database).flatMap((schema) =>
		schema.locked
			? []
			: schema.tables.map((t) => ({ schema: schema.name, name: t.name, kind: t.kind }))
	);
	for (const table of tables) {
		if (!schemas.includes(table.schema)) continue;
		const key = `${table.schema}.${table.name}`;
		const security = securityOf(database, key);
		const base = { schema: table.schema, name: table.name, kind: table.kind, signature: null };
		if (table.kind === 'materialized_view') {
			out.push({
				...base,
				state: 'closed',
				reason: 'kind_not_supported',
				rls: null,
				realtime: null,
				policies: [],
				anon: [],
				authenticated: []
			});
			continue;
		}
		if (table.kind === 'view') {
			const open = security.security_invoker === true;
			out.push({
				...base,
				state: open ? 'open' : 'closed',
				reason: open ? null : 'not_security_invoker',
				rls: null,
				realtime: null,
				policies: [],
				anon: open ? ['select'] : [],
				authenticated: open ? ['select'] : []
			});
			continue;
		}
		const all: S['DataApiPrivilege'][] = ['select', 'insert', 'update', 'delete'];
		// Granted with RLS off while the API is on: open all the same, and nothing protects its rows.
		const unprotected = enabled && !security.rls && security.granted === true;
		const open = (security.rls && !security.revoked) || unprotected;
		out.push({
			...base,
			state: !open
				? 'closed'
				: unprotected
					? 'open'
					: security.policies.length === 0
						? 'no_policy'
						: 'open',
			reason: !security.rls ? 'rls_off' : security.revoked ? 'revoked' : null,
			rls: security.rls,
			realtime: security.realtime === true,
			policies: security.policies,
			anon: open ? all : [],
			authenticated: open ? all : []
		});
	}
	// One function of the demo, closed until someone switches it on by name.
	if (database.catalog === 'storefront' && schemas.includes('public'))
		out.push({
			schema: 'public',
			name: 'place_order',
			kind: 'function',
			signature: 'uuid, integer',
			state: 'closed',
			reason: 'not_switched_on',
			rls: null,
			realtime: null,
			policies: [],
			anon: [],
			authenticated: []
		});
	return out;
}

/** An identifier as Postgres reads it: quoted unless plain lower case. */
const quoted = (name: string) =>
	/^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`;

/** Tables with row level security, in every schema of the database. */
function rlsTables(database: MockDatabase): number {
	return catalogWith(database)
		.flatMap((schema) => schema.tables.map((t) => `${schema.name}.${t.name}`))
		.filter((key) => securityOf(database, key).rls).length;
}

/** Production's database, which decides whether the switch asks about the app's server. */
function productionDatabase(db: MockDb, projectId: string): MockDatabase | undefined {
	const env = db.environments.find((e) => e.project_id === projectId && e.kind === 'production');
	return db.databases.find((d) => d.environment_id === env?.id && d.status !== 'deleting');
}

function adviceOf(
	database: MockDatabase,
	objects: S['DataApiObject'][],
	serverBypassesRls: boolean | null
): S['DataApiAdvice'][] {
	const out: S['DataApiAdvice'][] = [];
	for (const o of objects) {
		const name = `${quoted(o.schema)}.${quoted(o.name)}`;
		// The app's own server obeys RLS: a table it has no policy for looks empty to it.
		const forServer = (roles: string[]) => roles.includes('app') || roles.includes('public');
		if (
			o.kind === 'table' &&
			o.rls &&
			serverBypassesRls !== true &&
			!o.policies.some((p) => forServer(p.roles))
		)
			out.push({
				rule: 'no_policy_for_server',
				level: 'warning',
				schema: o.schema,
				object: o.name,
				policy: null,
				column: null,
				fix: `create policy "App server" on ${name} for all to app using (true) with check (true);`
			});
		if (o.kind === 'table' && o.rls === false && o.state === 'open')
			out.push({
				rule: 'open_against_rules',
				level: 'error',
				schema: o.schema,
				object: o.name,
				policy: null,
				column: null,
				fix: `alter table ${name} enable row level security;`
			});
		else if (o.kind === 'table' && o.rls === false)
			out.push({
				rule: 'table_without_rls',
				// Closed here, whatever it would be elsewhere: worth knowing, not an alarm.
				level: 'info',
				schema: o.schema,
				object: o.name,
				policy: null,
				column: null,
				fix: `alter table ${name} enable row level security;`
			});
		for (const p of o.policies) {
			if (p.using?.includes('user_metadata'))
				out.push({
					rule: 'policy_reads_user_metadata',
					level: 'error',
					schema: o.schema,
					object: o.name,
					policy: p.name,
					column: null,
					fix: null
				});
			// Everyone may read is a choice; the app's own server is trusted with every row.
			if (p.using === 'true' && p.command !== 'select' && !p.roles.every((r) => r === 'app'))
				out.push({
					rule: 'policy_always_true',
					level: p.command === 'insert' ? 'warning' : 'error',
					schema: o.schema,
					object: o.name,
					policy: p.name,
					column: null,
					fix: null
				});
			if (p.using?.includes('auth.uid()') && !p.using.includes('(select auth.uid())'))
				out.push({
					rule: 'policy_calls_auth_per_row',
					level: 'warning',
					schema: o.schema,
					object: o.name,
					policy: p.name,
					column: null,
					fix: `alter policy "${p.name}" on ${name} using (${p.using.replace('auth.uid()', '(select auth.uid())')});`
				});
			const column = /^\(?(\w+) = /.exec(p.using ?? '')?.[1];
			if (column && !securityOf(database, name).indexed?.includes(column))
				out.push({
					rule: 'policy_column_without_index',
					level: 'info',
					schema: o.schema,
					object: o.name,
					policy: p.name,
					column,
					fix: `create index on ${name} (${column});`
				});
		}
	}
	const order = { error: 0, warning: 1, info: 2 };
	return out.sort((a, b) => order[a.level] - order[b.level]);
}

/** Applies the console's own SQL for a table to the mock: the form's statements, nothing else. */
export function recordStatement(database: MockDatabase, sql: string): void {
	const name = (raw: string) => {
		const [a, b] = raw.replace(/"/g, '').split('.');
		return b ? { schema: a, name: b } : { schema: 'public', name: a };
	};
	const create =
		/^\s*create table\s+((?:"[^"]+"|\w+)(?:\.(?:"[^"]+"|\w+))?)\s*\(([\s\S]*)\)\s*;?\s*$/i.exec(
			sql
		);
	if (create) {
		const { schema, name: table } = name(create[1]);
		database.created_tables ??= [];
		if (database.created_tables.some((t) => t.schema === schema && t.name === table)) return;
		const columns = create[2]
			.split(/,(?![^(]*\))/)
			.map((part) => part.trim())
			.filter((part) => part && !/^primary key/i.test(part))
			.map((part) => {
				const [col = '', type = 'text'] = part.replace(/"/g, '').split(/\s+/);
				return {
					name: col,
					type: type.toLowerCase(),
					nullable: !/not null|primary key/i.test(part),
					primary_key: /primary key/i.test(part),
					default: /default\s+(.+?)(\s+not null|\s+primary key|$)/i.exec(part)?.[1] ?? null
				};
			});
		database.created_tables.push({ schema, name: table, columns });
		securityOf(database, `${schema}.${table}`);
		return;
	}
	const rls =
		/^\s*alter table\s+((?:"[^"]+"|\w+)(?:\.(?:"[^"]+"|\w+))?)\s+(enable|disable) row level security/i.exec(
			sql
		);
	if (rls) {
		const { schema, name: table } = name(rls[1]);
		securityOf(database, `${schema}.${table}`).rls = rls[2].toLowerCase() === 'enable';
		return;
	}
	const published =
		/^\s*alter publication supabase_realtime\s+(add|drop) table\s+((?:"[^"]+"|\w+)(?:\.(?:"[^"]+"|\w+))?)\s*;?\s*$/i.exec(
			sql
		);
	if (published) {
		const { schema, name: table } = name(published[2]);
		securityOf(database, `${schema}.${table}`).realtime = published[1].toLowerCase() === 'add';
		return;
	}
	const index =
		/^\s*create index\s+(?:\w+\s+)?on\s+((?:"[^"]+"|\w+)(?:\.(?:"[^"]+"|\w+))?)\s*\(\s*(\w+)\s*\)\s*;?\s*$/i.exec(
			sql
		);
	if (index) {
		const { schema, name: table } = name(index[1]);
		const security = securityOf(database, `${schema}.${table}`);
		security.indexed = [...(security.indexed ?? []), index[2]];
		return;
	}
	const altered =
		/^\s*alter policy\s+"([^"]+)"\s+on\s+((?:"[^"]+"|\w+)(?:\.(?:"[^"]+"|\w+))?)\s+using\s*\(([\s\S]*)\)\s*;?\s*$/i.exec(
			sql
		);
	if (altered) {
		const { schema, name: table } = name(altered[2]);
		const found = securityOf(database, `${schema}.${table}`).policies.find(
			(p) => p.name === altered[1]
		);
		if (found) found.using = altered[3].trim();
		return;
	}
	const policy =
		/^\s*create policy\s+"([^"]+)"\s+on\s+((?:"[^"]+"|\w+)(?:\.(?:"[^"]+"|\w+))?)\s+for\s+(\w+)\s+to\s+([\w, ]+?)\s+(using\s*\(([\s\S]*?)\))?\s*(with check\s*\(([\s\S]*)\))?\s*;?\s*$/i.exec(
			sql
		);
	if (policy) {
		const { schema, name: table } = name(policy[2]);
		securityOf(database, `${schema}.${table}`).policies.push({
			name: policy[1],
			command: policy[3].toLowerCase() as Policy['command'],
			permissive: true,
			roles: policy[4].split(',').map((r) => r.trim()),
			using: policy[6]?.trim() ?? null,
			check: policy[8]?.trim() ?? null
		});
	}
}

function databaseOf(ctx: Ctx, projectId: string, environmentId: string): MockDatabase {
	const env = ctx.db.environments.find((e) => e.id === environmentId && e.project_id === projectId);
	if (!env) return fail(404, 'not_found');
	const database = ctx.db.databases.find(
		(d) => d.environment_id === env.id && d.status !== 'deleting'
	);
	if (!database) return fail(404, 'not_found');
	return database;
}

/** Tests can say the server is too old: sessionStorage['oxarium-mock-data-api-old'] = '1'. */
const tooOld = () =>
	typeof sessionStorage !== 'undefined' &&
	sessionStorage.getItem('oxarium-mock-data-api-old') === '1';

/** The platform's own schemas and Postgres': never exposed. */
const REFUSED = [
	'auth',
	'auth_private',
	'billing',
	'ledger',
	'extensions',
	'information_schema',
	'_platform'
];

/** The setting with what a request changes of it, checked. */
function changed(ctx: Ctx, projectId: string, was: DataApiSetting): DataApiSetting {
	const next: DataApiSetting = {
		...was,
		...Object.fromEntries(Object.entries(ctx.body).filter(([name]) => name in was))
	};
	validate([
		[
			'schemas',
			next.schemas.length > 0 &&
				!next.schemas.some((name) => REFUSED.includes(name) || name.startsWith('pg_')),
			'invalid_format'
		],
		[
			'max_rows',
			Number.isInteger(next.max_rows) && next.max_rows >= 1 && next.max_rows <= 10_000,
			'invalid_format'
		],
		...LIMITS.map((field): [string, boolean, string] => [
			field,
			Number.isInteger(next[field]) && next[field] >= 1000 && next[field] <= 60_000,
			'out_of_range'
		])
	]);
	if (next.enabled && !was.enabled) {
		if (tooOld()) fail(409, 'data_api_not_ready');
		// Never switched on silently over tables that may keep customers apart with RLS; an agent
		// always says it, because production may hold other tables by the time somebody approves.
		if (next.server_bypasses_rls === null) {
			const production = productionDatabase(ctx.db, projectId);
			if (ctx.principal?.kind === 'token' || (production && rlsTables(production) > 0))
				fail(422, 'validation_failed', [{ field: 'server_bypasses_rls', code: 'required' }]);
			next.server_bypasses_rls = true;
		}
	}
	return next;
}

function put(db: MockDb, projectId: string, next: DataApiSetting, by: Actor): void {
	const api = dataApiOf(db, projectId);
	if (next.enabled && !api.enabled) {
		api.enabled_at = now();
		api.enabled_by = by;
	} else if (!next.enabled) {
		api.enabled_at = null;
		api.enabled_by = null;
	}
	Object.assign(api, next);
}

/** What a request does, in one sentence for the approver. */
function detailOf(
	db: MockDb,
	projectId: string,
	was: DataApiSetting,
	next: DataApiSetting
): string {
	const turningOn = next.enabled && !was.enabled;
	const parts = [
		next.enabled === was.enabled
			? 'change the Data API'
			: `switch the Data API ${next.enabled ? 'on' : 'off'}`
	];
	const opened = next.schemas.filter(
		(name) => next.enabled && (turningOn || !was.schemas.includes(name))
	);
	const production = productionDatabase(db, projectId);
	if (production && opened.length > 0) {
		const tables = objectsOf(production, opened, false).filter((o) => o.kind === 'table');
		const count = (state: S['DataApiObject']['state']) =>
			tables.filter((o) => o.state === state).length;
		parts.push(
			`in production ${count('open')} tables open, ${count('no_policy')} without a policy, ${count('closed')} stay closed`
		);
	}
	if (turningOn || next.server_bypasses_rls !== was.server_bypasses_rls)
		parts.push(`the app's server ${next.server_bypasses_rls ? 'skips' : 'obeys'} RLS`);
	const who = {
		anon_timeout_ms: 'visitors',
		user_timeout_ms: 'users',
		server_timeout_ms: 'the server'
	};
	const only = next.realtime_private_only;
	if (next.realtime !== was.realtime || (turningOn && next.realtime))
		parts.push(
			!next.realtime ? 'realtime off' : only ? 'realtime on, private channels only' : 'realtime on'
		);
	else if (only !== was.realtime_private_only)
		parts.push(`realtime: ${only ? 'private channels only' : 'public channels too'}`);
	const limits = LIMITS.filter((field) => next[field] !== was[field]).map(
		(field) => `${who[field]} ${next[field] / 1000} s`
	);
	if (limits.length > 0) parts.push(`time limits: ${limits.join(', ')}`);
	if (opened.length > 0) parts.push(`schemas ${next.schemas.join(', ')}`);
	return parts.join('; ');
}

/** 202: an agent's request, checked as a person's is; nothing changes before an admin approves it. */
function hold(ctx: Ctx, project: MockProject, was: DataApiSetting, next: DataApiSetting): Response {
	const production = ctx.db.environments.find(
		(env) => env.project_id === project.id && env.kind === 'production'
	);
	if (!production) return fail(404, 'not_found');
	const approval: MockApproval = {
		id: uuid(),
		workspace_id: project.workspace_id,
		status: 'pending',
		action: 'data_api.update' as ApprovalAction,
		resource: {
			project_id: project.id,
			project_name: project.name,
			environment_id: production.id,
			environment_name: production.name,
			environment_kind: production.kind,
			key: null,
			detail: detailOf(ctx.db, project.id, was, next),
			data_api: next
		},
		requested_by: actorOf(ctx.principal!),
		requested_at: now(),
		expires_at: new Date(Date.now() + 7 * DAY).toISOString(),
		decided_by: null,
		decided_at: null,
		note: null,
		value: JSON.stringify(was),
		reason: changeReason(ctx)
	};
	ctx.db.approvals.unshift(approval);
	audit(
		ctx,
		project.workspace_id,
		'approval.requested',
		{ type: 'approval', id: approval.id, name: approval.action },
		{ project_id: project.id, metadata: { environment: production.name } }
	);
	return json(202, approvalView(approval));
}

/** Makes an approved change; refused when the setting is no longer what it was asked over. */
export function applyDataApiApproval(ctx: Ctx, approval: MockApproval): void {
	const { project_id: projectId, data_api: next } = approval.resource;
	if (!next || JSON.stringify(settingOf(dataApiOf(ctx.db, projectId))) !== approval.value)
		return fail(409, 'data_api_changed');
	put(ctx.db, projectId, next, approval.requested_by);
}

/**
 * The objects of one environment's database: of the exposed schemas, or of those that the caller
 * names, where one that is not served says what opening it would give.
 */
function objectsAsked(ctx: Ctx, projectId: string, database: MockDatabase): S['DataApiObject'][] {
	const api = dataApiOf(ctx.db, projectId);
	const asked = ctx.url.searchParams.get('schemas')?.split(',') ?? api.schemas;
	return asked.flatMap((name) =>
		objectsOf(database, [name], api.enabled && api.schemas.includes(name))
	);
}

export const dataApiRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/projects/:project/data-api',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			return json(200, view(ctx.db, project.id));
		}
	],
	[
		'PATCH',
		'/v1/projects/:project/data-api',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			const token = ctx.principal?.kind === 'token';
			requireRole(ctx, project.workspace_id, token ? 'developer' : 'admin');
			requireScope(ctx, 'databases:write', project.id);
			const was = settingOf(dataApiOf(ctx.db, project.id));
			const next = changed(ctx, project.id, was);
			if (token && JSON.stringify(next) !== JSON.stringify(was))
				return hold(ctx, project, was, next);
			put(ctx.db, project.id, next, actorOf(ctx.principal!));
			return json(200, view(ctx.db, project.id));
		}
	],
	[
		'GET',
		'/v1/projects/:project/data-api/metrics',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			const environment = ctx.db.environments.find(
				(env) =>
					env.id === ctx.url.searchParams.get('environment_id') && env.project_id === project.id
			);
			if (!environment) return fail(404, 'not_found');
			const range = ctx.url.searchParams.get('range') ?? '24h';
			validate([['range', range in METRICS_STEP, 'invalid_format']]);
			return json(200, trafficOf(environment, range as MetricsRange));
		}
	],
	[
		'GET',
		'/v1/projects/:project/data-api/objects',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			const database = databaseOf(
				ctx,
				project.id,
				ctx.url.searchParams.get('environment_id') ?? ''
			);
			return json(200, {
				data: objectsAsked(ctx, project.id, database),
				truncated: false,
				rls_tables: rlsTables(database)
			});
		}
	],
	[
		'GET',
		'/v1/projects/:project/data-api/advice',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			const database = databaseOf(
				ctx,
				project.id,
				ctx.url.searchParams.get('environment_id') ?? ''
			);
			return json(200, {
				data: adviceOf(
					database,
					objectsAsked(ctx, project.id, database),
					dataApiOf(ctx.db, project.id).server_bypasses_rls
				)
			});
		}
	]
];
