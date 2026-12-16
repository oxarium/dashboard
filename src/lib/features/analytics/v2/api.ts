// Web analytics v2 (contract insights.md "Web analytics v2", AN-04): answers about one
// environment's raw events, kept by `oxa-analytics`. The routes answer `501` while the server
// runs without it (`Meta.features` lacks `analytics_v2`); the v1 page is the fallback then.
import { ApiError, draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { queryOptions } from '@tanstack/svelte-query';
import { addErrorCopy } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';

// What only analytics v2 answers with.
addErrorCopy({ query_too_large: m.error_query_too_large });

type S = components['schemas'];
export type V2Range = S['AnalyticsV2Range'];
export type V2Filter = S['AnalyticsV2Filter'];
export type V2Step = S['AnalyticsV2Step'];
export type V2Query = S['AnalyticsV2Query'];
export type FilterOp = V2Filter['op'];
export type Compare = NonNullable<V2Query['compare']>;
export type Interval = NonNullable<V2Query['interval']>;
export type AnalyticsShard = S['AnalyticsShard'];
export type AnalyticsPlacement = S['AnalyticsPlacement'];

/** A row of an answer: dimension values and metrics by their names. */
export type Row = Record<string, string | number | null>;
export type Period = { totals: Row; rows?: Row[]; series?: Row[] };
export type Answer = Period & { compare?: Period; estimated: boolean; data_until: string | null };

export type Overview = Answer & {
	pages: Row[];
	entry_pages: Row[];
	sources: Row[];
	campaigns: Row[];
	countries: Row[];
	devices: Row[];
	browsers: Row[];
	operating_systems: Row[];
	events: Row[];
};

export type Realtime = {
	visitors_5m: number;
	visitors_30m: number;
	per_minute: Row[];
	pages: Row[];
	sources: Row[];
	countries: Row[];
	events: Row[];
	estimated: boolean;
	data_until: string | null;
};

export type FunnelStep = {
	step: number;
	actors: number;
	conversion: number;
	conversion_from_previous: number;
	median_seconds: number | null;
};
export type Funnel = {
	steps: FunnelStep[];
	breakdown?: { value: string | null; steps: FunnelStep[] }[];
	estimated: boolean;
};
export type FunnelOrder = 'ordered' | 'strict' | 'any';
export type Actor = 'visitor' | 'user';

export type Cohort = { cohort: string; size: number; returned: number[] };
export type Retention = {
	period: 'day' | 'week' | 'month';
	by: Actor;
	cohorts: Cohort[];
	estimated: boolean;
};

/** A node of a path: an event or a page; `null` where the session ended (or began). */
export type PathNode = { event: string } | { page: string } | null;
export type PathEdge = { step: number; from: PathNode; to: PathNode; sessions: number };
export type Paths = {
	sessions: number;
	direction: 'next' | 'previous';
	edges: PathEdge[];
	estimated: boolean;
};

export type SqlAnswer = {
	columns: string[];
	rows: (string | number | boolean | null | object)[][];
	row_count: number;
	duration_ms: number;
	data_until_flush?: string | null;
};

/** The console's limits (insights.md "Read-only SQL console"), shown beside it. */
export const SQL_LIMITS = { seconds: 10, rows: 10_000, mebibytes: 5, memoryMb: 64 } as const;

/** The periods the screens offer; the API takes any `last` up to 400 days, or two dates. */
export const RANGES = ['24h', '7d', '30d', '90d', '12mo'] as const;
export type RangeKey = (typeof RANGES)[number];

/** Dimensions a filter or a breakdown can use; `prop:<key>` adds any custom property. */
export const DIMENSIONS = [
	'name',
	'path',
	'entry_page',
	'exit_page',
	'host',
	'title',
	'referrer_source',
	'referrer_host',
	'utm_source',
	'utm_medium',
	'utm_campaign',
	'utm_term',
	'utm_content',
	'country',
	'region',
	'city',
	'language',
	'device',
	'browser',
	'browser_version',
	'os',
	'os_version',
	'screen',
	'source',
	'goal',
	'hour_of_day',
	'day_of_week'
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

/** Metrics the explorer offers; `events:<name>` and the goal metrics are built from a name. */
export const METRICS = [
	'visitors',
	'sessions',
	'pageviews',
	'events',
	'views_per_session',
	'bounce_rate',
	'engaged_seconds',
	'session_seconds',
	'users',
	'revenue',
	'purchases',
	'lcp_p75',
	'inp_p75',
	'cls_p75',
	'ttfb_p75'
] as const;
export type Metric = (typeof METRICS)[number];

export const FILTER_OPS = [
	'eq',
	'neq',
	'contains',
	'not_contains',
	'starts_with',
	'in',
	'not_in',
	'gt',
	'lt',
	'is_set',
	'is_not_set'
] as const satisfies FilterOp[];

/** Operators that take no value. */
export const VALUELESS: ReadonlySet<FilterOp> = new Set(['is_set', 'is_not_set']);

/** A custom property key as the server takes it. */
export const PROP_KEY = /^[a-z][a-z0-9_]{0,39}$/;
/** An event name as the server takes it. */
export const EVENT_NAME = /^[a-z][a-z0-9_]{0,39}$/;

/** A filter's value as the server takes it: numbers for `gt`/`lt`, a list for `in`/`not_in`. */
export function filterValue(op: FilterOp, text: string): V2Filter['value'] {
	if (VALUELESS.has(op)) return undefined;
	if (op === 'gt' || op === 'lt') return Number(text);
	if (op === 'in' || op === 'not_in')
		return text
			.split(',')
			.map((part) => part.trim())
			.filter(Boolean)
			.slice(0, 50);
	return text;
}

export function rangeOf(key: RangeKey): V2Range {
	return { last: key };
}

export const v2Keys = {
	all: (environmentId: string) => ['environment', environmentId, 'analytics-v2'] as const,
	kind: (environmentId: string, kind: string, body: unknown) =>
		['environment', environmentId, 'analytics-v2', kind, body] as const,
	shards: () => ['admin', 'analytics', 'shards'] as const,
	placement: (environmentId: string) => ['admin', 'analytics', 'placement', environmentId] as const
};

// The answers of these routes are typed `object` in the contract; the shapes above are the
// ones insights.md describes and `oxa-analytics` returns.
type Post = (
	path: string,
	init: unknown
) => Promise<{ data?: unknown; error?: unknown; response: Response }>;
const post = draftApi.POST as unknown as Post;

async function ask<T>(environmentId: string, kind: string, body: unknown): Promise<T> {
	return await unwrap(
		post(`/v1/environments/{environment_id}/analytics/v2/${kind}`, {
			params: { path: { environment_id: environmentId } },
			body
		}) as never
	);
}

/** Queries are questions, not changes: a failed one is shown in place, never retried blindly. */
const asked = <T>(environmentId: string, kind: string, body: unknown, enabled = true) =>
	queryOptions({
		queryKey: v2Keys.kind(environmentId, kind, body),
		queryFn: () => ask<T>(environmentId, kind, body),
		enabled,
		staleTime: 60_000,
		retry: (count: number, error: Error) =>
			count < 2 && error instanceof ApiError && error.code === 'overloaded'
	});

export type OverviewBody = { range: V2Range; compare?: Compare; filters?: V2Filter[] };
export const overviewQuery = (environmentId: string, body: OverviewBody) =>
	asked<Overview>(environmentId, 'overview', body);

export const exploreQuery = (environmentId: string, body: V2Query, enabled = true) =>
	asked<Answer>(environmentId, 'query', body, enabled);

export type FunnelBody = {
	range: V2Range;
	steps: V2Step[];
	window?: string;
	by?: Actor;
	order?: FunnelOrder;
	breakdown?: string;
	filters?: V2Filter[];
};
export const funnelQuery = (environmentId: string, body: FunnelBody, enabled = true) =>
	asked<Funnel>(environmentId, 'funnel', body, enabled);

export type RetentionBody = {
	range: V2Range;
	start?: V2Step;
	return?: V2Step;
	period?: 'day' | 'week' | 'month';
	by?: Actor;
};
export const retentionQuery = (environmentId: string, body: RetentionBody, enabled = true) =>
	asked<Retention>(environmentId, 'retention', body, enabled);

export type PathsBody = {
	range: V2Range;
	from: V2Step;
	direction?: 'next' | 'previous';
	steps?: number;
};
export const pathsQuery = (environmentId: string, body: PathsBody, enabled = true) =>
	asked<Paths>(environmentId, 'paths', body, enabled);

/** About 15 s behind the events: asked again every 15 s while the page is open. */
export const realtimeQuery = (environmentId: string) =>
	queryOptions({
		queryKey: v2Keys.kind(environmentId, 'realtime', null),
		queryFn: async () =>
			unwrap<Realtime>(
				(draftApi.GET as unknown as Post)(
					'/v1/environments/{environment_id}/analytics/v2/realtime',
					{ params: { path: { environment_id: environmentId } } }
				) as never
			),
		refetchInterval: 15_000,
		refetchIntervalInBackground: false
	});

/**
 * A statement of the SQL console. Its own error (DuckDB's message about the user's statement)
 * comes back as `detail`; the console shows it as plain text under our own sentence.
 */
export class SqlRefused extends Error {
	constructor(
		readonly code: 'not_read_only' | 'invalid' | 'too_large',
		readonly detail: string
	) {
		super(detail);
		this.name = 'SqlRefused';
	}
}

export async function runSql(environmentId: string, sql: string): Promise<SqlAnswer> {
	const result = await post('/v1/environments/{environment_id}/analytics/v2/sql', {
		params: { path: { environment_id: environmentId } },
		body: { sql }
	});
	if (result.response.status === 422 && result.error && typeof result.error === 'object') {
		const problem = result.error as { code?: string; detail?: string };
		const detail = problem.detail ?? '';
		if (problem.code === 'query_too_large') throw new SqlRefused('too_large', detail);
		throw new SqlRefused(detail.startsWith('not_read_only') ? 'not_read_only' : 'invalid', detail);
	}
	return unwrap<SqlAnswer>(Promise.resolve(result) as never);
}

// ------------------------------------------------------------- shards (operators)

export const shardsQuery = () =>
	queryOptions({
		queryKey: v2Keys.shards(),
		queryFn: async () =>
			(await unwrap(draftApi.GET('/v1/admin/analytics/shards'))).data as AnalyticsShard[],
		refetchInterval: 30_000
	});

export type ShardRegistration = {
	name: string;
	url: string;
	region?: string;
	/** https:// only: the certificate pin (`oxa-analytics fingerprint`); left out, read by a handshake. */
	tls_sha256?: string;
	capacity_bytes: number;
	capacity_events_s: number;
};

export const registerShard = (body: ShardRegistration) =>
	unwrap(draftApi.POST('/v1/admin/analytics/shards', { body }));

export const updateShard = (
	shardId: string,
	body: {
		state?: 'active' | 'draining' | 'retired';
		capacity_bytes?: number;
		capacity_events_s?: number;
	}
) =>
	unwrap(
		draftApi.PATCH('/v1/admin/analytics/shards/{shard_id}', {
			params: { path: { shard_id: shardId } },
			body
		})
	);

export const removeShard = (shardId: string) =>
	unwrap(
		draftApi.DELETE('/v1/admin/analytics/shards/{shard_id}', {
			params: { path: { shard_id: shardId } }
		})
	);

/** Pins the shard's certificate again (a rebuilt disk): the given one, or the one it has now. */
export const repinShard = (shardId: string, tlsSha256?: string) =>
	unwrap(
		draftApi.POST('/v1/admin/analytics/shards/{shard_id}/repin', {
			params: { path: { shard_id: shardId } },
			body: tlsSha256 ? { tls_sha256: tlsSha256 } : {}
		})
	);

/** A shard URL the backend takes: https, a unix socket, or plain http on a loopback address. */
export function shardUrlValid(url: string): boolean {
	if (/^unix:\/\S+$/.test(url)) return true;
	let at: URL;
	try {
		at = new URL(url);
	} catch {
		return false;
	}
	if (!at.hostname) return false;
	if (at.protocol === 'https:') return true;
	return (
		at.protocol === 'http:' &&
		(at.hostname === 'localhost' || at.hostname === '[::1]' || /^127\./.test(at.hostname))
	);
}

export const PIN = /^[0-9a-fA-F]{64}$/;

export const rebuildShard = (shardId: string) =>
	unwrap(
		draftApi.POST('/v1/admin/analytics/shards/{shard_id}/rebuild', {
			params: { path: { shard_id: shardId } }
		})
	);

export const placementQuery = (environmentId: string, enabled = true) =>
	queryOptions({
		queryKey: v2Keys.placement(environmentId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/admin/analytics/environments/{environment_id}', {
					params: { path: { environment_id: environmentId } }
				})
			),
		enabled,
		retry: false,
		// A move shows its phase: asked again while it runs.
		refetchInterval: (query) => (query.state.data?.state === 'moving' ? 2_000 : false)
	});

export const moveEnvironment = (environmentId: string, shardId: string) =>
	unwrap(
		draftApi.POST('/v1/admin/analytics/environments/{environment_id}/move', {
			params: { path: { environment_id: environmentId } },
			body: { shard_id: shardId }
		})
	);

/** A shard's health answer, as far as the page reads it (insights.md "Shards"). */
export type ShardHealth = {
	version?: string;
	pss_kib?: number;
	disk_bytes?: number;
	events_per_s?: number;
	staged_rows?: number;
	last_flush_at?: string | null;
	bucket?: {
		pending_flushes?: number;
		last_upload_at?: string | null;
		last_error?: string | null;
		/** Uploads wait until the control plane has reconciled the shard after a restart. */
		held?: boolean;
		/** Days removed from the bucket by retention. */
		expired_days?: number;
	};
};

export function healthOf(shard: AnalyticsShard): ShardHealth {
	return shard.health ?? {};
}

/** A shard's load as placement weighs it: the larger of its disk and its rate share. */
export function loadOf(shard: AnalyticsShard): number {
	const health = healthOf(shard);
	const disk = (health.disk_bytes ?? 0) / Math.max(1, shard.capacity_bytes);
	const rate = (health.events_per_s ?? 0) / Math.max(1, shard.capacity_events_s);
	return Math.max(disk, rate);
}
