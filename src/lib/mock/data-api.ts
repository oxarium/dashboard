/**
 * The project's Data API (`/rest/v1`), as the contract's `data-api` tag describes it: one switch for
 * the project, every environment; what each database's objects let `anon` and `authenticated` reach;
 * and findings with their fix. The objects follow the rules of the contract (a table needs row
 * level security, a view `security_invoker`, a function an `EXECUTE` grant of its own).
 */
import type { components } from '#lib/api/schema-draft.js';
import type { MetricsRange } from '#lib/api/types.js';
import { fail, json, projectById, requireRole, type Ctx, type Handler } from './context';
import type { MockDatabase, MockDb } from './db';
import { catalogFor, type ColumnType, type SampleSchema } from './catalog';
import { dataApiMetricsOf } from './data-api-metrics';
import { METRICS_STEP } from './database-metrics';
import { hosts } from './hosts';
import { projectRef } from './ref';

type S = components['schemas'];
type Policy = S['DataApiPolicy'];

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
	/** Missing in a state that was saved before they existed: the defaults. */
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
	return {
		project_id: projectId,
		...api,
		// State saved before the setting existed has none: undecided.
		server_bypasses_rls: api.server_bypasses_rls ?? null,
		anon_timeout_ms: api.anon_timeout_ms ?? 3000,
		user_timeout_ms: api.user_timeout_ms ?? 8000,
		server_timeout_ms: api.server_timeout_ms ?? 8000,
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
			requireRole(ctx, project.workspace_id, 'admin');
			// No API token or agent switches it: a person in the console does.
			if (ctx.principal?.kind !== 'account') fail(403, 'forbidden');
			const api = dataApiOf(ctx.db, project.id);
			const body = ctx.body;
			if (body.enabled === true && !api.enabled) {
				if (tooOld()) fail(409, 'data_api_not_ready');
				// Never switched on silently over tables that may keep customers apart with RLS.
				if (
					typeof body.server_bypasses_rls !== 'boolean' &&
					typeof api.server_bypasses_rls !== 'boolean'
				) {
					const production = productionDatabase(ctx.db, project.id);
					if (production && rlsTables(production) > 0)
						fail(422, 'validation_failed', [{ field: 'server_bypasses_rls', code: 'required' }]);
					api.server_bypasses_rls = true;
				}
				const account = (ctx.principal as { account: { id: string; name: string | null } }).account;
				api.enabled = true;
				api.enabled_at = new Date().toISOString();
				api.enabled_by = { type: 'account', id: account.id, name: account.name ?? '' };
			} else if (body.enabled === false) {
				api.enabled = false;
				api.enabled_at = null;
				api.enabled_by = null;
			}
			if (Array.isArray(body.schemas)) {
				const refused = [
					'auth',
					'auth_private',
					'billing',
					'ledger',
					'extensions',
					'information_schema',
					'_platform'
				];
				const schemas = (body.schemas as unknown[]).map(String);
				if (schemas.length === 0 || schemas.some((s) => refused.includes(s) || s.startsWith('pg_')))
					fail(422, 'validation_failed', [{ field: 'schemas', code: 'invalid_format' }]);
				api.schemas = schemas;
			}
			if (typeof body.auto_rls === 'boolean') api.auto_rls = body.auto_rls;
			if (typeof body.server_bypasses_rls === 'boolean')
				api.server_bypasses_rls = body.server_bypasses_rls;
			if (typeof body.anon_exact_count === 'boolean') api.anon_exact_count = body.anon_exact_count;
			for (const key of ['anon_timeout_ms', 'user_timeout_ms', 'server_timeout_ms'] as const) {
				const ms = body[key];
				if (ms === undefined) continue;
				if (!Number.isInteger(ms) || (ms as number) < 1000 || (ms as number) > 60_000)
					fail(422, 'validation_failed', [{ field: key, code: 'out_of_range' }]);
				api[key] = ms as number;
			}
			if (typeof body.max_rows === 'number') {
				if (!Number.isInteger(body.max_rows) || body.max_rows < 1 || body.max_rows > 10_000)
					fail(422, 'validation_failed', [{ field: 'max_rows', code: 'invalid_format' }]);
				api.max_rows = body.max_rows;
			}
			return json(200, view(ctx.db, project.id));
		}
	],
	[
		'GET',
		'/v1/projects/:project/data-api/metrics',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			const environmentId = ctx.url.searchParams.get('environment_id') ?? '';
			const range = ctx.url.searchParams.get('range') ?? '24h';
			if (!(range in METRICS_STEP))
				fail(422, 'validation_failed', [{ field: 'range', code: 'invalid' }]);
			const { enabled_at } = dataApiOf(ctx.db, project.id);
			return json(
				200,
				dataApiMetricsOf(
					databaseOf(ctx, project.id, environmentId),
					environmentId,
					range as MetricsRange,
					// In the preview it was on for as long as anybody looks back.
					enabled_at ? 0 : Infinity
				)
			);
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
				data: objectsOf(
					database,
					dataApiOf(ctx.db, project.id).schemas,
					dataApiOf(ctx.db, project.id).enabled
				),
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
					objectsOf(
						database,
						dataApiOf(ctx.db, project.id).schemas,
						dataApiOf(ctx.db, project.id).enabled
					),
					dataApiOf(ctx.db, project.id).server_bypasses_rls
				)
			});
		}
	]
];
