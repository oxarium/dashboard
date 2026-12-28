// What an import's state, errors and report mean, in words. Pure functions: the screens and the
// unit tests share them. Values newer than this dashboard fall back to their code.
import type { StatusView } from '#lib/features/fleet/status.js';
import { m } from '#lib/paraglide/messages.js';
import type { Import, ImportReport, ImportState } from './api';

type Database = NonNullable<ImportReport['database']>;
type Auth = NonNullable<ImportReport['auth']>;
type Vercel = NonNullable<ImportReport['vercel']>;
export type Rls = NonNullable<Database['rls']>;
export type Unmet = NonNullable<Database['unmet']>[number];
export type Extension = NonNullable<Database['extensions']>[number];
export type Variable = NonNullable<Vercel['variables']>[number];
export type Domain = NonNullable<Vercel['domains']>[number];
export type Check = NonNullable<NonNullable<ImportReport['verification']>['checks']>[number];

/** How often to look again (ms), or `false` when the import rests until someone acts. */
export function pollInterval(state: ImportState): number | false {
	switch (state) {
		case 'queued':
		case 'importing':
		case 'verifying':
		case 'cutover_queued':
		case 'cutting_over':
			return 2_000;
		// Decided by someone else, maybe in another tab: look now and then.
		case 'awaiting_approval':
			return 5_000;
		default:
			return false;
	}
}

const SOURCE_ENDED: Record<string, () => string> = {
	done: m.import_source_ended_done,
	time: m.import_source_ended_time,
	source: m.import_source_ended_source,
	admin: m.import_source_ended_admin,
	recovery: m.import_source_ended_recovery
};

/** Why the connection to the source was erased. */
export const sourceEnded = (by: string | null) => (by ? (SOURCE_ENDED[by]?.() ?? by) : '');

/** The looks at the source after a cutover, while its connection is kept. */
export const sourceKept = (report: ImportReport | undefined) =>
	Boolean(report?.cutover?.sessions?.looks?.source_kept_until);

/**
 * When to look again: the state's interval, or the moment the import expires when that comes
 * first (within the hour), so a page left open shows the expiry without a reload.
 */
export function nextLook(every: number | false, expiresAt: string | null | undefined, now: number) {
	const left = expiresAt ? Date.parse(expiresAt) - now + 1_000 : Infinity;
	if (!(left < 3_600_000)) return every;
	const at = Math.max(1_000, left);
	return every === false ? at : Math.min(every, at);
}

const ENDED: ReadonlySet<ImportState> = new Set(['completed', 'failed', 'canceled', 'expired']);

/** Not ended: the project's one open import (a second one answers `import_in_progress`). */
export const isOpen = (state: ImportState) => !ENDED.has(state);

/** Cancel is possible up to the approval; once a cutover was approved it runs to its end. */
export const canCancel = (state: ImportState) =>
	state === 'queued' ||
	state === 'importing' ||
	state === 'verifying' ||
	state === 'ready' ||
	state === 'awaiting_approval';

export const STATE_VIEW: Record<ImportState, () => StatusView> = {
	queued: () => ({ label: m.import_state_queued(), tone: 'progress' }),
	importing: () => ({ label: m.import_state_importing(), tone: 'progress' }),
	verifying: () => ({ label: m.import_state_verifying(), tone: 'progress' }),
	ready: () => ({ label: m.import_state_ready(), tone: 'success' }),
	awaiting_approval: () => ({ label: m.import_state_awaiting_approval(), tone: 'warning' }),
	cutover_queued: () => ({ label: m.import_state_cutover_queued(), tone: 'progress' }),
	cutting_over: () => ({ label: m.import_state_cutting_over(), tone: 'progress' }),
	completed: () => ({ label: m.import_state_completed(), tone: 'success' }),
	failed: () => ({ label: m.import_state_failed(), tone: 'danger' }),
	canceled: () => ({ label: m.import_state_canceled(), tone: 'neutral' }),
	expired: () => ({ label: m.import_state_expired(), tone: 'neutral' })
};

export function stateView(state: string): StatusView {
	return STATE_VIEW[state as ImportState]?.() ?? { label: state, tone: 'neutral' };
}

/** The way from start to production, in the order a person lives it. */
export const STEPS = [
	'queued',
	'importing',
	'verifying',
	'ready',
	'awaiting_approval',
	'cutting_over',
	'completed'
] as const;
export type Step = (typeof STEPS)[number];

export const STEP_LABEL: Record<Step, () => string> = {
	queued: m.import_step_queued,
	importing: m.import_step_importing,
	verifying: m.import_step_verifying,
	ready: m.import_step_ready,
	awaiting_approval: m.import_step_approval,
	cutting_over: m.import_step_cutover,
	completed: m.import_step_done
};

/** Index of the current step; every step is done when the import completed. */
export function stepIndex(state: ImportState): number {
	if (state === 'cutover_queued') return STEPS.indexOf('cutting_over');
	if (state === 'completed') return STEPS.length;
	const at = STEPS.indexOf(state as Step);
	return at === -1 ? 0 : at;
}

/**
 * What happened, and what to do about it. `cutover`: the error came back with an import that is
 * `ready` again (a failed or refused cutover); the finished steps are kept.
 */
export function errorText(code: string, cutover: boolean): string {
	switch (code) {
		case 'source_unreachable':
			return m.import_error_source_unreachable();
		case 'source_tls_failed':
			return m.import_error_source_tls_failed();
		case 'source_auth_failed':
			return m.import_error_source_auth_failed();
		case 'source_invalid':
			return cutover ? m.import_error_source_invalid_cutover() : m.import_error_source_invalid();
		case 'vercel_unauthorized':
			return m.import_error_vercel_unauthorized();
		case 'vercel_not_found':
			return m.import_error_vercel_not_found();
		case 'vercel_unavailable':
			return m.import_error_vercel_unavailable();
		case 'database_not_ready':
			return m.import_error_database_not_ready();
		case 'target_not_empty':
			return m.import_error_target_not_empty();
		case 'target_too_small':
			return m.import_error_target_too_small();
		case 'data_api_changed':
			return m.import_error_data_api_changed();
		case 'auth_disabled':
			return m.import_error_auth_disabled();
		case 'restore_failed':
			return cutover ? m.import_error_restore_failed_cutover() : m.import_error_restore_failed();
		case 'interrupted':
			return cutover ? m.import_error_interrupted_cutover() : m.import_error_interrupted();
		case 'internal':
			return m.import_error_internal();
		default:
			return m.import_error_unknown({ code });
	}
}

/** The error belongs to a cutover attempt (the import is back at `ready`), not to the import. */
export const isCutoverError = (item: Pick<Import, 'state' | 'error'>) =>
	item.state === 'ready' && Boolean(item.error);

// ------------------------------------------------------------------ report

export type TableTotals = {
	total: number;
	imported: number;
	rows: number;
	/** Tables not imported, or whose count written differs from the count read. */
	problems: NonNullable<Database['tables']>;
};

export function tableTotals(db: Database | undefined): TableTotals {
	const tables = db?.tables ?? [];
	return {
		total: tables.length,
		imported: tables.filter((t) => t.status === 'imported').length,
		rows: tables.reduce((sum, t) => sum + (t.rows_written ?? 0), 0),
		problems: tables.filter((t) => t.status !== 'imported' || rowsDiffer(t))
	};
}

export const rowsDiffer = (t: { rows_read?: number | null; rows_written?: number | null }) =>
	t.rows_read != null && t.rows_written != null && t.rows_read !== t.rows_written;

/** Carried over (installed or built in), still on its way, or not available here. */
export function extensionGroups(list: Extension[] = []) {
	return {
		carried: list.filter((e) => e.status === 'installed' || e.status === 'builtin'),
		waiting: list.filter((e) => e.status === 'requested' || e.status === 'pending'),
		missing: list.filter((e) => e.status === 'not_allowed')
	};
}

export function extensionNote(e: Extension): string {
	if (e.status === 'pending') return m.import_ext_pending();
	if (e.status === 'requested') return m.import_ext_requested();
	if (e.status === 'builtin') return m.import_ext_builtin();
	if (e.status === 'installed') return m.import_ext_installed();
	if (e.name === 'uuid-ossp') return m.import_ext_uuid_ossp();
	return e.supabase ? m.import_ext_supabase() : m.import_ext_not_allowed();
}

/** One thing that came and that somebody reached at the source and does not reach here. */
export type ClosedRow = {
	name: string;
	/** Who could do what there: `anon: select`. */
	could?: string;
	why: string;
	/** The statement that opens it, where one does. */
	sql?: string;
};

const CLOSED_WHY: Record<string, () => string> = {
	rls_off: m.data_api_reason_rls_off,
	not_security_invoker: m.data_api_reason_not_security_invoker,
	kind_not_supported: m.data_api_reason_kind_not_supported,
	not_switched_on: m.data_api_reason_not_switched_on,
	search_path_not_fixed: m.data_api_reason_search_path_not_fixed,
	policy_failed: m.import_closed_policy_failed,
	not_restored: m.import_closed_not_restored,
	narrower_wins: m.import_closed_narrower_wins,
	api_off: m.import_closed_api_off,
	grant_failed: m.import_closed_grant_failed
};
const closedWhy = (reason: string | null | undefined) =>
	reason ? (CLOSED_WHY[reason]?.() ?? reason) : '';

const could = (roles: [string, string[] | undefined][]) =>
	roles
		.filter(([, what]) => what && what.length > 0)
		.map(([role, what]) => `${role}: ${what!.join(', ')}`)
		.join(' · ');

/**
 * What visitors of the app reached at the source and do not reach here, in the server's order: tables
 * and views, those that answer with an error until something else is open, then functions.
 */
export function closedToVisitors(rls: Rls): ClosedRow[] {
	return [
		...(rls.closed ?? []).map((c) => ({
			name: `${c.schema}.${c.name}`,
			could: could([
				['anon', c.anon],
				['authenticated', c.authenticated]
			]),
			why: closedWhy(c.reason),
			sql: c.open_with ?? undefined
		})),
		...(rls.waiting ?? []).map((w) => ({
			name: `${w.schema}.${w.name}`,
			why: m.import_closed_needs({ names: w.needs.join(', ') })
		})),
		...(rls.functions ?? [])
			.filter((f) => f.state === 'off')
			.map((f) => ({
				name: `${f.schema}.${f.name}(${f.signature})`,
				why: closedWhy(f.reason),
				sql: f.open_with ?? undefined
			}))
	];
}

/** What came and the app's own server may use less than at the source. */
export const closedToServer = (rls: Rls): ClosedRow[] =>
	(rls.server ?? []).map((s) => ({
		name: s.name,
		could: s.privileges.join(', '),
		why: closedWhy(s.reason)
	}));

/** Policies: those that failed stand first, whoever reads the list has to look at them. */
export function policyGroups(rls: Rls | undefined) {
	const all = rls?.policies ?? [];
	return {
		failed: all.filter((p) => p.status === 'failed'),
		rest: all.filter((p) => p.status !== 'failed')
	};
}

/** Why something that came does not work here without a change. */
export const unmetWhy = (u: Unmet) =>
	u.kind === 'auth_trigger'
		? m.import_unmet_auth_trigger()
		: u.kind === 'realtime_off'
			? u.name === 'realtime.messages'
				? m.import_unmet_channels_off()
				: m.import_unmet_realtime_off({ names: (u.names ?? []).join(', ') })
			: m.import_unmet_names({ names: (u.names ?? []).join(', ') });

/** `{a: 2, b: 1}` as entries, largest first; zero counts left out. */
export function countEntries(counts: Record<string, number> | undefined): [string, number][] {
	return Object.entries(counts ?? {})
		.filter(([, n]) => n > 0)
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export const total = (counts: Record<string, number> | undefined) =>
	countEntries(counts).reduce((sum, [, n]) => sum + n, 0);

/** One line of the report about users: how many, and what of them. */
export type Counted = { count: number; text: string };

const PROVIDER: Record<string, string> = {
	google: 'Google',
	github: 'GitHub',
	gitlab: 'GitLab',
	apple: 'Apple',
	azure: 'Microsoft',
	facebook: 'Facebook',
	twitter: 'X (Twitter)',
	discord: 'Discord',
	bitbucket: 'Bitbucket',
	slack_oidc: 'Slack',
	linkedin: 'LinkedIn',
	linkedin_oidc: 'LinkedIn'
};

/** A provider newer than this dashboard, or one of the source's own (`custom:okta`), keeps its id. */
export const providerName = (id: string) => PROVIDER[id] ?? id;

const some = (rows: Counted[]) => rows.filter((row) => row.count > 0);

/** What comes along with the users, and with them. */
export function comesAlong(auth: Auth): Counted[] {
	return some([
		{ count: auth.importable ?? 0, text: m.import_users_come_users() },
		{ count: auth.with_password ?? 0, text: m.import_users_come_password() },
		...countEntries(auth.logins).map(([provider, count]) => ({
			count,
			text: m.import_users_come_login({ provider: providerName(provider) })
		})),
		{
			count: (auth.with_second_step ?? 0) - (auth.second_step_left ?? 0),
			text: m.import_users_come_second_step()
		},
		{ count: auth.sessions?.importable ?? 0, text: m.import_users_come_sessions() }
	]);
}

/** Who comes with less than they had, the heaviest first. */
export function comesWithLess(auth: Auth): Counted[] {
	return some([
		{ count: auth.app_metadata_left ?? 0, text: m.import_users_less_closed() },
		{ count: auth.second_step_left ?? 0, text: m.import_users_less_second_step() },
		{ count: auth.unconfirmed ?? 0, text: m.import_users_less_unconfirmed() },
		{ count: auth.sso ?? 0, text: m.import_users_less_sso() },
		{ count: auth.unsupported_hash ?? 0, text: m.import_users_less_hash() },
		{ count: auth.only_phone ?? 0, text: m.import_users_less_only_phone() },
		{ count: auth.with_passkey ?? 0, text: m.import_users_less_passkey() },
		{ count: auth.factors_left ?? 0, text: m.import_users_less_factors() },
		{ count: auth.phone_left ?? 0, text: m.import_users_less_phone() },
		{ count: auth.user_metadata_left ?? 0, text: m.import_users_less_metadata() },
		{ count: auth.login_taken ?? 0, text: m.import_users_less_login_taken() },
		...countEntries(auth.unsupported_providers).map(([provider, count]) => ({
			count,
			text: m.import_users_less_login({ provider: providerName(provider) })
		}))
	]);
}

const SKIP_REASON: Record<string, () => string> = {
	invalid_email: m.import_users_skip_invalid_email,
	duplicate_email: m.import_users_skip_duplicate_email,
	duplicate_phone: m.import_users_skip_duplicate_phone,
	deleted: m.import_users_skip_deleted
};

/** Who does not come, by reason. */
export function staysBehind(auth: Auth): Counted[] {
	return some([
		{ count: auth.address_taken ?? 0, text: m.import_users_skip_address_taken() },
		...countEntries(auth.skipped).map(([reason, count]) => ({
			count,
			text: SKIP_REASON[reason]?.() ?? reason
		}))
	]);
}

const SESSION_LEFT: Record<string, () => string> = {
	too_many: m.import_sessions_left_too_many,
	second_step: m.import_sessions_left_second_step,
	encrypted: m.import_sessions_left_encrypted,
	other_apps: m.import_sessions_left_other_apps,
	older: m.import_sessions_left_older
};

/** Sessions that stay behind, by reason: their users sign in again. */
export const sessionsBehind = (auth: Auth): Counted[] =>
	countEntries(auth.sessions?.left).map(([reason, count]) => ({
		count,
		text: SESSION_LEFT[reason]?.() ?? reason
	}));

/**
 * The option that the app's client needs so that browsers find the session that they have. None when
 * the project's API host takes the source's name: supabase-js looks under the same one then.
 */
export function storageKey(auth: Auth): string | null {
	const host = auth.api_host;
	if (host?.state === 'free' || host?.state === 'set') return null;
	return `auth: { storageKey: 'sb-${host?.label ?? '<ref>'}-auth-token' }`;
}

const VARIABLE_STATUS: Record<string, () => string> = {
	preview: m.import_var_preview,
	staged: m.import_var_staged,
	development_only: m.import_var_development_only,
	branch_specific: m.import_var_branch_specific,
	platform: m.import_var_platform,
	managed: m.import_var_managed,
	invalid_key: m.import_var_invalid_key,
	too_large: m.import_var_too_large,
	unreadable: m.import_var_unreadable
};

export const variableStatus = (status: string) => VARIABLE_STATUS[status]?.() ?? status;

/** Set on the preview or waiting for production, or not carried over at all. */
export const variableCarried = (v: Variable) =>
	(v.status ?? []).some((s) => s === 'preview' || s === 'staged');

/** A variable the person has to set by hand (the value exists but could not be carried). */
export const variableNeedsHand = (v: Variable) =>
	(v.status ?? []).some((s) => s === 'unreadable' || s === 'too_large' || s === 'invalid_key');

const DOMAIN_STATUS: Record<string, () => string> = {
	staged: m.import_domain_staged,
	added: m.import_domain_added,
	taken: m.import_domain_taken,
	platform: m.import_domain_platform,
	branch_specific: m.import_domain_branch_specific,
	invalid: m.import_domain_invalid,
	limit: m.import_domain_limit
};

export const domainStatus = (status: string) => DOMAIN_STATUS[status]?.() ?? status;

export const domainTone = (status: string): StatusView['tone'] =>
	status === 'added' ? 'success' : status === 'staged' ? 'neutral' : 'warning';

const CHECK_NAME: Record<string, () => string> = {
	rows: m.import_check_rows,
	objects: m.import_check_objects,
	extensions: m.import_check_extensions,
	rls: m.import_check_rls,
	time_limits: m.import_check_time_limits,
	users: m.import_check_users,
	app_metadata: m.import_check_app_metadata,
	sessions: m.import_check_sessions,
	variables: m.import_check_variables,
	domains: m.import_check_domains
};

export const checkName = (name: string | undefined) => (name && CHECK_NAME[name]?.()) ?? name ?? '';

/** A check in the server's words: its first sentence, and the rest where that is long. */
export function checkDetail(detail = ''): [first: string, rest: string] {
	const end = detail.search(/\. (?=[\p{Lu}\d])/u);
	if (end === -1 || detail.length - end < 160) return [detail, ''];
	return [detail.slice(0, end + 1), detail.slice(end + 2)];
}

export function checkView(status: string | undefined): StatusView {
	if (status === 'passed') return { label: m.import_check_passed(), tone: 'success' };
	if (status === 'failed') return { label: m.import_check_failed(), tone: 'danger' };
	return { label: m.import_check_warning(), tone: 'warning' };
}

/** What `report.cutover` says was written to production, step by step. */
export type CutoverSteps = {
	database?: { tables: number; rows: number; failed: number };
	users?: { inserted: number; existing: number };
	variables?: { written: string[]; managed: string[] };
	domains?: { added: string[] };
	/** `wanted: false`: they were left behind, and everybody signs in again. */
	sessions?: { wanted: boolean; written: number };
	/** After an attempt that ended without its database: the accounts it took back, and those that stay. */
	taken_back?: { accounts: number; still_here: number };
};

const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const list = (v: unknown) =>
	Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** `report.cutover` is loosely typed in the contract: read only what is there. */
export function cutoverSteps(report: ImportReport | undefined): CutoverSteps {
	const cut = (report?.cutover ?? {}) as Record<string, Record<string, unknown> | undefined>;
	const out: CutoverSteps = {};
	if (cut.database)
		out.database = {
			tables: num(cut.database.tables),
			rows: num(cut.database.rows),
			failed: num(cut.database.failed)
		};
	if (cut.users)
		out.users = { inserted: num(cut.users.inserted), existing: num(cut.users.existing) };
	if (cut.variables)
		out.variables = { written: list(cut.variables.written), managed: list(cut.variables.managed) };
	if (cut.domains) out.domains = { added: list(cut.domains.added) };
	if (cut.sessions)
		out.sessions = { wanted: cut.sessions.wanted !== false, written: num(cut.sessions.written) };
	if (cut.taken_back)
		out.taken_back = {
			accounts: num(cut.taken_back.accounts),
			still_here: num(cut.taken_back.still_here)
		};
	return out;
}

/** What the cutover will write, counted from the report (the approval says it in the server's words). */
export function cutoverPlan(report: ImportReport | undefined) {
	const vercel = report?.vercel;
	return {
		tables: report?.database ? (report.database.tables ?? []).length : null,
		rows: report?.database ? tableTotals(report.database).rows : null,
		users: report?.auth ? (report.auth.importable ?? 0) : null,
		variables: vercel
			? (vercel.variables ?? []).filter((v) => (v.status ?? []).includes('staged')).length
			: null,
		domains: vercel ? (vercel.domains ?? []).filter((d) => d.status === 'staged').length : null
	};
}
