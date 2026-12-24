// Mock of web analytics v2 (contract insights.md "Web analytics v2"; development only): a year of
// made-up events per environment, kept in memory, and a small query engine over them, so that
// filters, breakdowns, funnels, retention and paths answer consistently with one another. Plus
// the operators' shard map. Off with sessionStorage['oxarium-mock-analytics-v2'] = '0' (v1 only);
// 'down' makes every v2 question answer 503, as while oxa-analytics is unreachable; 'busy' is a
// shop with thousands of visitors a week in its last two months (the README pictures); 'embedded' is a
// self-hosted server without oxa-analytics: the overview without filters and realtime answer,
// without countries and devices, and every other question is 501.
import {
	DAY,
	Problem,
	environmentById,
	fail,
	json,
	empty,
	requireOperator,
	requireRole,
	str,
	type Ctx,
	type Handler
} from './context';
import { uuid } from './db';

const KEY = 'oxarium-mock-analytics-v2';
const flag = () => (typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(KEY));
export const analyticsV2On = () => flag() !== '0';
export const analyticsV2Embedded = () => flag() === 'embedded';

// ------------------------------------------------------------------ made-up events

type Event = {
	at: number;
	name: string;
	visitor: string;
	session: number;
	user: string | null;
	path: string | null;
	host: string;
	title: string | null;
	referrer_source: string | null;
	referrer_host: string | null;
	utm_source: string | null;
	utm_medium: string | null;
	utm_campaign: string | null;
	country: string;
	region: string;
	city: string;
	language: string;
	device: string;
	browser: string;
	os: string;
	screen: number;
	props: Record<string, string | number | boolean>;
	revenue_minor: number | null;
	currency: string | null;
	lcp: number | null;
	inp: number | null;
	cls: number | null;
	ttfb: number | null;
};
type Session = {
	id: number;
	entry: string;
	exit: string;
	pageviews: number;
	engaged_ms: number;
	length_ms: number;
};

function rng(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
function hash(text: string): number {
	let h = 2166136261;
	for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
	return h >>> 0;
}
const pick = <L extends readonly (readonly [unknown, number])[]>(
	r: () => number,
	list: L
): L[number][0] => {
	const total = list.reduce((s, [, w]) => s + w, 0);
	let x = r() * total;
	for (const [value, weight] of list) if ((x -= weight) <= 0) return value;
	return list[list.length - 1][0];
};

const PAGES = [
	['/', 30],
	['/pricing', 14],
	['/blog/launch-week', 8],
	['/blog/postgres-tips', 6],
	['/docs', 10],
	['/docs/getting-started', 8],
	['/about', 3],
	['/signup', 6],
	['/app', 9],
	['/checkout', 4]
] as const;
const COUNTRIES = [
	[['ID', 'Jakarta', 'Jakarta'], 46],
	[['SG', 'Singapore', 'Singapore'], 12],
	[['MY', 'Kuala Lumpur', 'Kuala Lumpur'], 9],
	[['US', 'California', 'San Francisco'], 10],
	[['DE', 'Berlin', 'Berlin'], 6],
	[['JP', 'Tokyo', 'Tokyo'], 5],
	[['IN', 'Karnataka', 'Bengaluru'], 7],
	[['AU', 'New South Wales', 'Sydney'], 5]
] as const;
const SOURCES = [
	[[null, null, null, null, null], 34],
	[['Google', 'google.com', null, null, null], 28],
	[['GitHub', 'github.com', null, null, null], 9],
	[['X', 'x.com', 'x', 'social', 'launch_week'], 7],
	[['Newsletter', null, 'newsletter', 'email', 'december_digest'], 8],
	[['Hacker News', 'news.ycombinator.com', null, null, null], 6],
	[['Google Ads', 'google.com', 'google', 'cpc', 'brand_search'], 8]
] as const;
const DEVICES = [
	[['desktop', 'Chrome', 'macOS', 1440], 30],
	[['desktop', 'Chrome', 'Windows', 1920], 18],
	[['mobile', 'Safari', 'iOS', 390], 20],
	[['mobile', 'Chrome', 'Android', 410], 22],
	[['desktop', 'Firefox', 'Linux', 1920], 5],
	[['tablet', 'Safari', 'iPadOS', 820], 5]
] as const;
const TITLES: Record<string, string> = {
	'/': 'Storefront',
	'/pricing': 'Pricing',
	'/docs': 'Docs',
	'/signup': 'Sign up',
	'/app': 'Dashboard',
	'/checkout': 'Checkout'
};

type Store = { events: Event[]; sessions: Map<number, Session>; generatedAt: number };
const stores = new Map<string, Store>();

/** A year of traffic, growing towards today, with weekends quieter; previews get a trickle. */
function storeOf(environmentId: string, kind: string): Store {
	const known = stores.get(environmentId);
	if (known) return known;
	const r = rng(hash(environmentId));
	const now = Date.now();
	const events: Event[] = [];
	const sessions = new Map<number, Session>();
	const scale = kind === 'production' ? 1 : 0.04;
	const busy = kind === 'production' && flag() === 'busy';
	const people: string[] = [];
	const users = new Map<string, string>();
	let sessionId = 1;
	for (let d = 400; d >= 0; d--) {
		const day = now - d * DAY;
		const weekday = new Date(day).getUTCDay();
		const growth = 0.35 + 0.65 * ((400 - d) / 400);
		const count = Math.round(
			(18 + r() * 10) *
				growth *
				(weekday === 0 || weekday === 6 ? 0.6 : 1) *
				scale *
				(busy && d <= 60 ? 22 : 1)
		);
		for (let s = 0; s < count; s++) {
			const start = day - DAY + r() * DAY;
			if (start > now - 60_000) continue;
			// Some come back: the same visitor (a persistent id) and, once signed up, the same user.
			const returning = people.length > 0 && r() < 0.35;
			const visitor = returning
				? people[Math.floor(r() * people.length)]
				: (hash(`${environmentId}/${d}/${s}`) >>> 0).toString(16).padStart(8, '0') + 'a1b2c3d4';
			if (!returning) people.push(visitor);
			// Signed-up people come back the most: a third of returning sessions are theirs.
			const signedUp = [...users.keys()];
			const comeback =
				returning && signedUp.length > 0 && r() < 0.35
					? signedUp[Math.floor(r() * signedUp.length)]
					: null;
			const who = comeback ?? visitor;
			let user = users.get(who) ?? null;
			const [country, region, city] = pick(r, COUNTRIES);
			const [referrer_source, referrer_host, utm_source, utm_medium, utm_campaign] = pick(
				r,
				SOURCES
			);
			const [device, browser, os, screen] = pick(r, DEVICES);
			const base: Omit<Event, 'at' | 'name' | 'path' | 'title' | 'props'> = {
				visitor: who,
				session: sessionId,
				user,
				host: 'shop.example.com',
				referrer_source,
				referrer_host,
				utm_source,
				utm_medium,
				utm_campaign,
				country,
				region,
				city,
				language: country === 'ID' ? 'id-ID' : 'en-US',
				device,
				browser,
				os,
				screen,
				revenue_minor: null,
				currency: null,
				lcp: null,
				inp: null,
				cls: null,
				ttfb: null
			};
			let at = start;
			let path = pick(r, PAGES) as string;
			const entry = path;
			const views = 1 + Math.floor(r() * r() * 5);
			let engaged = 0;
			for (let v = 0; v < views; v++) {
				events.push({
					...base,
					at,
					name: 'pageview',
					path,
					title: TITLES[path] ?? null,
					props: {}
				});
				events.push({
					...base,
					at: at + 2000,
					name: 'vitals',
					path,
					title: null,
					props: {},
					lcp: Math.round(900 + r() * 2400),
					inp: Math.round(40 + r() * 260),
					cls: Math.round(r() * 25) / 100,
					ttfb: Math.round(80 + r() * 600)
				});
				// The busy shop: most who see one page leave within seconds (a bounce rate of about 40 %).
				const stay = busy && views === 1 && r() < 0.75 ? 2000 + r() * 6000 : 4000 + r() * 90_000;
				engaged += stay * 0.7;
				at += stay;
				// Where people go next: pricing → signup → app, blog → docs.
				path =
					path === '/'
						? pick(r, [
								['/pricing', 5],
								['/docs', 3],
								['/blog/launch-week', 2]
							])
						: path === '/pricing'
							? pick(r, [
									['/signup', 4],
									['/', 2],
									['/docs', 2]
								])
							: path === '/signup'
								? '/app'
								: path.startsWith('/blog')
									? pick(r, [
											['/docs', 3],
											['/pricing', 2],
											['/', 1]
										])
									: path === '/app'
										? pick(r, [
												['/checkout', 2],
												['/docs', 2]
											])
										: pick(r, PAGES);
				if (path === '/app' && user === null && r() < 0.55) {
					// From the signup on, the visitor's events carry the new user.
					user = `user_${who.slice(0, 8)}`;
					users.set(who, user);
					base.user = user;
					events.push({
						...base,
						at: at - 500,
						name: 'signup',
						path: null,
						title: null,
						props: { plan: r() < 0.3 ? 'pro' : 'free' }
					});
				}
				if (path === '/checkout' && r() < 0.6) {
					const plan = r() < 0.7 ? 'pro' : 'team';
					events.push({
						...base,
						at: at + 1000,
						name: 'purchase',
						path: null,
						title: null,
						props: { plan, seats: 1 + Math.floor(r() * 5) },
						revenue_minor: plan === 'pro' ? 29_000_00 : 99_000_00,
						currency: 'IDR'
					});
				}
				if (r() < 0.12) {
					events.push({
						...base,
						at: at - 200,
						name: 'click_cta',
						path: null,
						title: null,
						props: {
							button: pick(r, [
								['hero', 3],
								['pricing_card', 2],
								['footer', 1]
							])
						}
					});
				}
			}
			const last = events[events.length - 1];
			sessions.set(sessionId, {
				id: sessionId,
				entry,
				exit: last.path ?? entry,
				pageviews: views,
				engaged_ms: engaged,
				length_ms: at - start
			});
			sessionId++;
		}
	}
	events.sort((a, b) => a.at - b.at);
	const store = { events, sessions, generatedAt: now };
	stores.set(environmentId, store);
	return store;
}

// ------------------------------------------------------------------ the query engine

type Filter = { field: string; op: string; value?: unknown };
type Span = { from: number; to: number };
type Row = Record<string, string | number | null>;

const DIMENSIONS = new Set([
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
	'currency',
	'goal',
	'hour_of_day',
	'day_of_week',
	'visitor_id',
	'user_id'
]);
const OPS = new Set([
	'eq',
	'neq',
	'in',
	'not_in',
	'contains',
	'not_contains',
	'starts_with',
	'gt',
	'lt',
	'is_set',
	'is_not_set'
]);
const PROP = /^prop:[a-z][a-z0-9_]{0,39}$/;
const NOT_GOALS = new Set(['pageview', 'engagement', 'vitals']);

function field(store: Store, e: Event, name: string): string | number | null {
	if (name.startsWith('prop:')) {
		const v = e.props[name.slice(5)];
		return v === undefined ? null : typeof v === 'boolean' ? String(v) : v;
	}
	switch (name) {
		case 'goal':
			return NOT_GOALS.has(e.name) ? null : e.name;
		case 'entry_page':
			return store.sessions.get(e.session)?.entry ?? null;
		case 'exit_page':
			return store.sessions.get(e.session)?.exit ?? null;
		case 'hour_of_day':
			return new Date(e.at).getUTCHours();
		case 'day_of_week':
			return ((new Date(e.at).getUTCDay() + 6) % 7) + 1;
		case 'visitor_id':
			return e.visitor;
		case 'user_id':
			return e.user;
		case 'source':
			return e.revenue_minor !== null ? 'platform' : 'script';
		case 'browser_version':
		case 'os_version':
		case 'utm_term':
		case 'utm_content':
			return null;
		default: {
			const v = (e as unknown as Record<string, unknown>)[name];
			return v === undefined || v === null ? null : (v as string | number);
		}
	}
}

function matches(store: Store, e: Event, filters: Filter[]): boolean {
	return filters.every((f) => {
		const v = field(store, e, f.field);
		const want = f.value;
		switch (f.op) {
			case 'eq':
				return v !== null && String(v) === String(want);
			case 'neq':
				return v === null || String(v) !== String(want);
			case 'in':
				return v !== null && (want as unknown[]).map(String).includes(String(v));
			case 'not_in':
				return v === null || !(want as unknown[]).map(String).includes(String(v));
			case 'contains':
				return v !== null && String(v).includes(String(want));
			case 'not_contains':
				return v === null || !String(v).includes(String(want));
			case 'starts_with':
				return v !== null && String(v).startsWith(String(want));
			case 'gt':
				return v !== null && Number(v) > Number(want);
			case 'lt':
				return v !== null && Number(v) < Number(want);
			case 'is_set':
				return v !== null;
			default:
				return v === null;
		}
	});
}

function checkFilters(filters: unknown): Filter[] {
	if (filters === undefined) return [];
	if (!Array.isArray(filters) || filters.length > 20) fail(422, 'validation_failed');
	for (const f of filters as Filter[]) {
		if (!f || typeof f.field !== 'string' || !OPS.has(f.op)) fail(422, 'validation_failed');
		if (!DIMENSIONS.has(f.field) && !PROP.test(f.field)) fail(422, 'validation_failed');
		if ((f.op === 'in' || f.op === 'not_in') && !Array.isArray(f.value))
			fail(422, 'validation_failed');
	}
	return filters as Filter[];
}

function spanOf(range: unknown, now: number): Span {
	const r = range as { last?: string; from?: string; to?: string } | undefined;
	if (r?.last) {
		const m = /^(\d+)(m|h|d|mo)$/.exec(r.last);
		if (!m) fail(422, 'validation_failed');
		const n = Number(m![1]);
		const unit = { m: 60_000, h: 3_600_000, d: DAY, mo: 30 * DAY }[m![2] as 'm' | 'h' | 'd' | 'mo'];
		return { from: now - n * unit, to: now };
	}
	if (r?.from && r.to) {
		const from = Date.parse(`${r.from}T00:00:00Z`);
		const to = Date.parse(`${r.to}T00:00:00Z`) + DAY;
		if (!(from < to)) fail(422, 'validation_failed');
		return { from, to };
	}
	return fail(422, 'validation_failed');
}

const median = (values: number[]) => {
	if (values.length === 0) return null;
	const s = values.toSorted((a, b) => a - b);
	return s[Math.floor(s.length / 2)];
};
const p75 = (values: number[]) => {
	if (values.length === 0) return null;
	const s = values.toSorted((a, b) => a - b);
	return s[Math.floor(s.length * 0.75)];
};
const round = (n: number) => Math.round(n * 1000) / 1000;

const METRICS = new Set([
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
]);
function checkMetric(metric: string) {
	if (METRICS.has(metric)) return;
	if (/^(events|conversions|conversion_rate):[a-z][a-z0-9_]{0,39}$/.test(metric)) return;
	if (/^revenue:[A-Z]{3}$/.test(metric) || /^(sum|avg):prop:[a-z][a-z0-9_]{0,39}$/.test(metric))
		return;
	fail(422, 'validation_failed');
}

function measure(store: Store, events: Event[], metric: string): number | null {
	const sessionsOf = () => [...new Set(events.map((e) => e.session))];
	switch (metric) {
		case 'visitors':
			return new Set(events.map((e) => e.visitor)).size;
		case 'sessions':
			return new Set(events.map((e) => e.session)).size;
		case 'pageviews':
			return events.filter((e) => e.name === 'pageview').length;
		case 'events':
			// Custom events only, as oxa-analytics counts them (page views are `pageviews`).
			return events.filter((e) => !['pageview', 'vitals', 'engagement'].includes(e.name)).length;
		case 'users':
			return new Set(events.map((e) => e.user).filter(Boolean)).size;
		case 'purchases':
			return events.filter((e) => e.name === 'purchase').length;
		case 'revenue':
			return events.reduce((s, e) => s + (e.revenue_minor ?? 0), 0);
		case 'views_per_session': {
			const sessions = sessionsOf().length;
			return sessions ? round(measure(store, events, 'pageviews')! / sessions) : 0;
		}
		case 'bounce_rate': {
			const list = sessionsOf().map((id) => store.sessions.get(id)!);
			if (list.length === 0) return 0;
			return round(
				list.filter((s) => s.pageviews <= 1 && s.engaged_ms < 10_000).length / list.length
			);
		}
		case 'engaged_seconds':
		case 'session_seconds': {
			const list = sessionsOf().map((id) => store.sessions.get(id)!);
			if (list.length === 0) return 0;
			const key = metric === 'engaged_seconds' ? 'engaged_ms' : 'length_ms';
			return Math.round(list.reduce((s, x) => s + x[key], 0) / list.length / 1000);
		}
		case 'lcp_p75':
		case 'inp_p75':
		case 'cls_p75':
		case 'ttfb_p75': {
			const key = metric.slice(0, -4) as 'lcp' | 'inp' | 'cls' | 'ttfb';
			return p75(events.map((e) => e[key]).filter((v): v is number => v !== null));
		}
	}
	const [kind, ...rest] = metric.split(':');
	const name = rest.join(':');
	if (kind === 'events') return events.filter((e) => e.name === name).length;
	if (kind === 'conversions')
		return new Set(events.filter((e) => e.name === name).map((e) => e.visitor)).size;
	if (kind === 'conversion_rate') {
		const all = measure(store, events, 'visitors')!;
		return all ? round(measure(store, events, `conversions:${name}`)! / all) : 0;
	}
	if (kind === 'revenue')
		return events
			.filter((e) => e.currency === name)
			.reduce((s, e) => s + (e.revenue_minor ?? 0), 0);
	const values = events
		.map((e) => e.props[name.slice(5)])
		.filter((v): v is number => typeof v === 'number');
	if (kind === 'sum') return values.reduce((s, v) => s + v, 0);
	return values.length ? round(values.reduce((s, v) => s + v, 0) / values.length) : null;
}

const pad = (n: number) => String(n).padStart(2, '0');
function bucketOf(at: number, interval: string): number {
	const d = new Date(at);
	switch (interval) {
		case 'minute':
			return Math.floor(at / 60_000) * 60_000;
		case 'hour':
			return Math.floor(at / 3_600_000) * 3_600_000;
		case 'week': {
			const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
			return day - ((d.getUTCDay() + 6) % 7) * DAY;
		}
		case 'month':
			return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
		default:
			return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
	}
}
function nextBucket(at: number, interval: string): number {
	if (interval === 'month') {
		const d = new Date(at);
		return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
	}
	return at + { minute: 60_000, hour: 3_600_000, day: DAY, week: 7 * DAY }[interval as 'day'];
}
const local = (at: number) => {
	const d = new Date(at);
	return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
};

type Query = {
	range: unknown;
	metrics: string[];
	dimensions?: string[];
	interval?: string;
	filters?: Filter[];
	compare?: string;
	order_by?: { metric: string; dir?: string }[];
	limit?: number;
};

function period(store: Store, q: Query, span: Span) {
	const events = store.events.filter(
		(e) => e.at >= span.from && e.at < span.to && matches(store, e, q.filters ?? [])
	);
	const values = (list: Event[]) =>
		Object.fromEntries(q.metrics.map((metric) => [metric, measure(store, list, metric)]));
	const out: { totals: Row; rows?: Row[]; series?: Row[] } = { totals: values(events) };
	const dims = q.dimensions ?? [];
	if (dims.length) {
		const groups = new Map<string, Event[]>();
		// Rows by event name list what people did: the tracker's own vitals and engagement
		// pings are not events of their own (they feed the vitals and time measures).
		const byName = dims.includes('name');
		for (const e of events) {
			if (byName && (e.name === 'vitals' || e.name === 'engagement')) continue;
			const k = JSON.stringify(dims.map((d) => field(store, e, d)));
			const list = groups.get(k);
			if (list) list.push(e);
			else groups.set(k, [e]);
		}
		const order = q.order_by?.[0] ?? { metric: q.metrics[0], dir: 'desc' };
		out.rows = [...groups.entries()]
			.map(([k, list]) => {
				const parts = JSON.parse(k) as (string | number | null)[];
				return {
					...Object.fromEntries(dims.map((d, i) => [d, parts[i] ?? null])),
					...values(list)
				};
			})
			.sort((a, b) => {
				const x = Number(a[order.metric] ?? 0);
				const y = Number(b[order.metric] ?? 0);
				return order.dir === 'asc' ? x - y : y - x;
			})
			.slice(0, q.limit ?? 100);
	}
	if (q.interval) {
		const byBucket = new Map<number, Event[]>();
		for (const e of events) {
			const b = bucketOf(e.at, q.interval);
			const list = byBucket.get(b);
			if (list) list.push(e);
			else byBucket.set(b, [e]);
		}
		const series: Row[] = [];
		for (
			let b = bucketOf(span.from, q.interval);
			b < span.to && series.length < 2000;
			b = nextBucket(b, q.interval)
		) {
			series.push({ bucket: local(b), ...values(byBucket.get(b) ?? []) });
		}
		out.series = series;
	}
	return out;
}

function run(store: Store, q: Query, now: number) {
	if (!Array.isArray(q.metrics) || q.metrics.length === 0 || q.metrics.length > 12)
		fail(422, 'validation_failed');
	q.metrics.forEach(checkMetric);
	const dims = q.dimensions ?? [];
	if (
		dims.length > 3 ||
		dims.some((d) => (!DIMENSIONS.has(d) && !PROP.test(d)) || d === 'user_id' || d === 'visitor_id')
	)
		fail(422, 'validation_failed');
	q.filters = checkFilters(q.filters);
	const span = spanOf(q.range, now);
	const answer: Record<string, unknown> = period(store, q, span);
	if (q.compare === 'previous_period' || q.compare === 'previous_year') {
		const shift = q.compare === 'previous_year' ? 365 * DAY : span.to - span.from;
		answer.compare = period(store, q, { from: span.from - shift, to: span.to - shift });
	}
	const newest = store.events.findLast((e) => e.at < span.to)?.at;
	answer.estimated = false;
	answer.data_until = newest ? new Date(newest).toISOString() : null;
	return answer;
}

// ------------------------------------------------------------------ journeys

/** A string member of a request body, or the default. */
const text = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback);

type Step = { event?: string; page?: string; filters?: Filter[] };
function checkStep(step: unknown): Step {
	const s = step as Step;
	if (!s || (s.event === undefined) === (s.page === undefined)) fail(422, 'validation_failed');
	if (s.event !== undefined && !/^[a-z][a-z0-9_]{0,39}$/.test(s.event))
		fail(422, 'validation_failed');
	if (s.page !== undefined && (!s.page.startsWith('/') || s.page.length > 200))
		fail(422, 'validation_failed');
	return { ...s, filters: checkFilters(s.filters) };
}
function hits(store: Store, e: Event, step: Step): boolean {
	if (step.event !== undefined && e.name !== step.event) return false;
	if (step.page !== undefined) {
		if (e.name !== 'pageview' || e.path === null) return false;
		const ok = step.page.endsWith('*')
			? e.path.startsWith(step.page.slice(0, -1))
			: e.path === step.page;
		if (!ok) return false;
	}
	return matches(store, e, step.filters ?? []);
}
function windowMs(text: string): number {
	const m = /^(\d+)(m|h|d)$/.exec(text);
	if (!m) return fail(422, 'validation_failed');
	return Number(m[1]) * { m: 60_000, h: 3_600_000, d: DAY }[m[2] as 'm' | 'h' | 'd'];
}

function funnel(store: Store, body: Record<string, unknown>, now: number) {
	const steps = (body.steps as unknown[] | undefined)?.map(checkStep) ?? [];
	if (steps.length < 2 || steps.length > 8) fail(422, 'validation_failed');
	const span = spanOf(body.range, now);
	const filters = checkFilters(body.filters);
	const within = windowMs(text(body.window, '1d'));
	const byUser = body.by === 'user';
	const order = text(body.order, 'ordered');
	const breakdown = text(body.breakdown, '') || null;
	if (breakdown && !DIMENSIONS.has(breakdown) && !PROP.test(breakdown))
		fail(422, 'validation_failed');
	const actors = new Map<string, Event[]>();
	for (const e of store.events) {
		if (e.at < span.from || e.at >= span.to || e.name === 'vitals' || !matches(store, e, filters))
			continue;
		const who = byUser ? e.user : e.visitor;
		if (!who) continue;
		const list = actors.get(who);
		if (list) list.push(e);
		else actors.set(who, [e]);
	}
	type Reach = { reached: number; times: number[]; value: string | number | null };
	const reaches: Reach[] = [];
	for (const list of actors.values()) {
		const first = list.findIndex((e) => hits(store, e, steps[0]));
		if (first < 0) continue;
		const start = list[first];
		const times: number[] = [start.at];
		let at = first;
		for (let k = 1; k < steps.length; k++) {
			let found = -1;
			for (let i = order === 'any' ? first + 1 : at + 1; i < list.length; i++) {
				const e = list[i];
				if (e.at - start.at > within) break;
				if (hits(store, e, steps[k])) {
					found = i;
					break;
				}
				if (order === 'strict') break;
			}
			if (found < 0) break;
			times.push(list[found].at);
			at = found;
		}
		reaches.push({
			reached: times.length,
			times,
			value: breakdown ? field(store, start, breakdown) : null
		});
	}
	const summarize = (group: Reach[]) => {
		const counts = steps.map((_, k) => group.filter((r) => r.reached > k).length);
		return steps.map((_, k) => ({
			step: k,
			actors: counts[k],
			conversion: counts[0] ? round(counts[k] / counts[0]) : 0,
			conversion_from_previous: k === 0 ? 1 : counts[k - 1] ? round(counts[k] / counts[k - 1]) : 0,
			median_seconds:
				k === 0
					? null
					: median(
							group
								.filter((r) => r.reached > k)
								.map((r) => Math.round((r.times[k] - r.times[order === 'any' ? 0 : k - 1]) / 1000))
						)
		}));
	};
	const answer: Record<string, unknown> = { steps: summarize(reaches), estimated: false };
	if (breakdown) {
		const groups = new Map<string, Reach[]>();
		for (const r of reaches) {
			const k = JSON.stringify(r.value);
			const list = groups.get(k);
			if (list) list.push(r);
			else groups.set(k, [r]);
		}
		answer.breakdown = [...groups.entries()]
			.sort((a, b) => b[1].length - a[1].length)
			.slice(0, 10)
			.map(([k, group]) => ({
				value: JSON.parse(k) as string | number | null,
				steps: summarize(group)
			}));
	}
	return answer;
}

function retention(store: Store, body: Record<string, unknown>, now: number) {
	const span = spanOf(body.range, now);
	const start = checkStep(body.start ?? { event: 'signup' });
	const back = body.return === undefined ? null : checkStep(body.return);
	const unit = text(body.period, 'week');
	if (!['day', 'week', 'month'].includes(unit)) fail(422, 'validation_failed');
	const byUser = (body.by ?? 'user') === 'user';
	const cohortOf = new Map<string, number>();
	const active = new Map<string, Set<number>>();
	for (const e of store.events) {
		if (e.at < span.from || e.at >= span.to || e.name === 'vitals') continue;
		const who = byUser ? e.user : e.visitor;
		if (!who) continue;
		const p = bucketOf(e.at, unit);
		if (!cohortOf.has(who) && hits(store, e, start)) cohortOf.set(who, p);
		if (back ? hits(store, e, back) : true) {
			const set = active.get(who) ?? new Set<number>();
			set.add(p);
			active.set(who, set);
		}
	}
	const cohorts = new Map<number, { size: number; returned: number[] }>();
	const periods: number[] = [];
	for (let p = bucketOf(span.from, unit); p < span.to; p = nextBucket(p, unit)) periods.push(p);
	for (const [who, cohort] of cohortOf) {
		const c = cohorts.get(cohort) ?? { size: 0, returned: [] };
		c.size++;
		const from = periods.indexOf(cohort);
		for (const p of active.get(who) ?? []) {
			const k = periods.indexOf(p) - from;
			if (k < 0) continue;
			while (c.returned.length <= k) c.returned.push(0);
			c.returned[k]++;
		}
		cohorts.set(cohort, c);
	}
	return {
		period: unit,
		by: byUser ? 'user_id' : 'visitor_id',
		cohorts: [...cohorts.entries()]
			.sort((a, b) => a[0] - b[0])
			.map(([at, c]) => ({ cohort: local(at).slice(0, 10), size: c.size, returned: c.returned })),
		estimated: false
	};
}

type Node = { event: string } | { page: string } | null;
function paths(store: Store, body: Record<string, unknown>, now: number) {
	const span = spanOf(body.range, now);
	const from = checkStep(body.from);
	const filters = checkFilters(body.filters);
	const steps = Number(body.steps ?? 3);
	if (!(steps >= 1 && steps <= 5)) fail(422, 'validation_failed');
	const next = (body.direction ?? 'next') === 'next';
	const bySession = new Map<number, Node[]>();
	for (const e of store.events) {
		if (e.at < span.from || e.at >= span.to || e.name === 'vitals' || !matches(store, e, filters))
			continue;
		const node: Node = e.name === 'pageview' ? { page: e.path! } : { event: e.name };
		const list = bySession.get(e.session) ?? [];
		const last = list[list.length - 1];
		if (JSON.stringify(last) !== JSON.stringify(node)) list.push(node);
		bySession.set(e.session, list);
	}
	const target = JSON.stringify(
		from.event !== undefined ? { event: from.event } : { page: from.page }
	);
	let sessions = 0;
	const counts = new Map<string, number>();
	for (const list of bySession.values()) {
		const at = list.findIndex((n) => JSON.stringify(n) === target);
		if (at < 0) continue;
		sessions++;
		let prev: Node = list[at];
		for (let k = 1; k <= steps; k++) {
			const i = next ? at + k : at - k;
			const node = i >= 0 && i < list.length ? list[i]! : null;
			const key = JSON.stringify([k, prev, node]);
			counts.set(key, (counts.get(key) ?? 0) + 1);
			if (node === null) break;
			prev = node;
		}
	}
	const edges = [...counts.entries()]
		.map(([k, n]) => {
			const [step, a, b] = JSON.parse(k) as [number, Node, Node];
			return { step, from: a, to: b, sessions: n };
		})
		.sort((a, b) => a.step - b.step || b.sessions - a.sessions);
	const kept = [1, 2, 3, 4, 5].flatMap((s) => edges.filter((e) => e.step === s).slice(0, 10));
	return { sessions, direction: next ? 'next' : 'previous', edges: kept, estimated: false };
}

/** What happens now: made up per minute, so it moves while the page is open. */
function realtime() {
	const now = Date.now();
	const minute = Math.floor(now / 60_000) * 60_000;
	const pages = new Map<string, { visitors: number; pageviews: number }>();
	const per_minute: Row[] = [];
	let v5 = 0;
	let v30 = 0;
	for (let i = 29; i >= 0; i--) {
		const at = minute - i * 60_000;
		const r = rng(at / 60_000);
		const visitors = Math.round(3 + r() * 9 + 4 * Math.sin(at / 600_000));
		const pageviews = visitors + Math.round(r() * visitors);
		per_minute.push({
			bucket: local(at),
			visitors,
			pageviews,
			events: pageviews + Math.round(r() * 4)
		});
		v30 += visitors;
		if (i < 5) v5 += visitors;
		const page = pick(r, PAGES) as string;
		const p = pages.get(page) ?? { visitors: 0, pageviews: 0 };
		p.visitors += visitors;
		p.pageviews += pageviews;
		pages.set(page, p);
	}
	return {
		visitors_5m: Math.round(v5 * 0.6),
		visitors_30m: Math.round(v30 * 0.45),
		per_minute,
		pages: [...pages.entries()]
			.map(([path, p]) => ({ path, ...p }))
			.sort((a, b) => b.visitors - a.visitors)
			.slice(0, 10),
		sources: [
			{ referrer_source: null, visitors: Math.round(v30 * 0.2) },
			{ referrer_source: 'Google', visitors: Math.round(v30 * 0.14) },
			{ referrer_source: 'X', visitors: Math.round(v30 * 0.06) }
		],
		countries: [
			{ country: 'ID', visitors: Math.round(v30 * 0.25) },
			{ country: 'SG', visitors: Math.round(v30 * 0.08) },
			{ country: 'US', visitors: Math.round(v30 * 0.05) }
		],
		events: [
			{ goal: 'signup', events: 3, visitors: 3 },
			{ goal: 'click_cta', events: 7, visitors: 6 }
		],
		estimated: false,
		data_until: new Date(now - 15_000).toISOString()
	};
}

function sql(store: Store, text: string) {
	const statement = text.trim().replace(/;\s*$/, '');
	if (!/^(select|with)\b/i.test(statement) || statement.includes(';'))
		throw new Problem(422, 'validation_failed', undefined, {
			detail: 'not_read_only: only one SELECT statement can run'
		});
	// DuckDB parses as Postgres does: `at` is a keyword (AT TIME ZONE), so the column needs quotes.
	const keyword = /(?<!["\w])at\s*([<>=!]+)/i.exec(statement);
	if (keyword)
		throw new Problem(422, 'validation_failed', undefined, {
			detail: `not_read_only: syntax error at or near "${keyword[1]}"`
		});
	const missing = /\b(boom|nonexistent)\b/i.exec(statement);
	if (missing)
		throw new Problem(422, 'validation_failed', undefined, {
			detail: `Binder Error: Referenced column "${missing[1]}" not found in FROM clause!`
		});
	if (/limit\s+(\d+)/i.test(statement) && Number(/limit\s+(\d+)/i.exec(statement)![1]) > 10_000)
		throw new Problem(422, 'query_too_large', undefined, {
			detail: 'more than 10000 rows; add a LIMIT or aggregate'
		});
	const started = performance.now();
	const week = Date.now() - 7 * DAY;
	const groups = new Map<string, { events: number; visitors: Set<string> }>();
	for (const e of store.events) {
		if (e.at < week) continue;
		const g = groups.get(e.name) ?? { events: 0, visitors: new Set() };
		g.events++;
		g.visitors.add(e.visitor);
		groups.set(e.name, g);
	}
	const rows = [...groups.entries()]
		.sort((a, b) => b[1].events - a[1].events)
		.slice(0, 20)
		.map(([name, g]) => [name, g.events, g.visitors.size]);
	return {
		columns: ['name', 'events', 'visitors'],
		rows,
		row_count: rows.length,
		duration_ms: Math.max(3, Math.round(performance.now() - started)),
		data_until_flush: new Date(Date.now() - 4 * 60_000).toISOString()
	};
}

// ------------------------------------------------------------------ routes

function open(ctx: Ctx, embedded = false) {
	if (!analyticsV2On() || (analyticsV2Embedded() && !embedded)) fail(501, 'not_supported');
	const { env, project } = environmentById(ctx, ctx.params.env);
	requireRole(ctx, project.workspace_id, 'viewer');
	if (flag() === 'down')
		throw new Problem(503, 'overloaded', undefined, undefined, { 'retry-after': '5' });
	return { store: storeOf(env.id, env.kind), project };
}

const ask =
	(
		answer: (store: Store, body: Record<string, unknown>, now: number) => unknown,
		embedded = false
	): Handler =>
	(ctx) => {
		const { store } = open(ctx, embedded);
		return json(200, answer(store, ctx.body, Date.now()));
	};

// ------------------------------------------------------------------ shards (operators)

type Shard = {
	id: string;
	name: string;
	url: string;
	region: string;
	state: 'active' | 'draining' | 'down' | 'retired';
	capacity_bytes: number;
	capacity_events_s: number;
	environments: number;
	tls_sha256: string | null;
	health: Record<string, unknown>;
	last_seen_at: string | null;
	created_at: string;
};
type Placement = {
	shard_id: string;
	state: 'active' | 'moving';
	target_shard_id: string | null;
	phase: 'copying' | 'sealing' | null;
	version: number;
	moved_at?: number;
};

/** A made-up certificate pin (64 hex) for a seed. */
const pinOf = (seed: string) =>
	Array.from({ length: 8 }, (_, i) => hash(`${seed}:${i}`).toString(16).padStart(8, '0')).join('');

/** What the backend takes as a shard URL: https, a unix socket, or http on loopback only. */
function shardUrlOk(url: string): boolean {
	if (/^unix:\/\S+$/.test(url)) return true;
	return (
		/^https:\/\/[^\s/]+(:\d+)?\/?$/.test(url) ||
		/^http:\/\/(127\.[\d.]+|localhost|\[::1\])(:\d+)?\/?$/.test(url)
	);
}

let shards: Shard[] | null = null;
const placements = new Map<string, Placement>();
function shardList(): Shard[] {
	if (shards) return shards;
	const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
	const health = (
		disk: number,
		rate: number,
		pss: number,
		error: string | null = null,
		bucket: { held?: boolean; expired_days?: number } = {}
	) => ({
		version: '0.1.0',
		pss_kib: pss,
		disk_bytes: disk,
		events_per_s: rate,
		staged_rows: Math.round(rate * 40),
		last_flush_at: ago(90_000),
		bucket: {
			pending_flushes: error ? 7 : 0,
			uploaded_files: 1840,
			last_upload_at: ago(error ? 1_900_000 : 95_000),
			last_error: error,
			held: bucket.held ?? false,
			expired_days: bucket.expired_days ?? 0
		}
	});
	shards = [
		{
			id: uuid(),
			name: 'local',
			url: 'unix:/run/oxarium/analytics.sock',
			region: 'sgp',
			state: 'active',
			capacity_bytes: 200e9,
			capacity_events_s: 2000,
			environments: 6,
			tls_sha256: null,
			health: health(41e9, 380, 118_400, null, { expired_days: 3 }),
			last_seen_at: ago(20_000),
			created_at: ago(40 * DAY)
		},
		{
			id: uuid(),
			name: 'sgp-2',
			url: 'https://10.0.4.12:7300',
			region: 'sgp',
			state: 'active',
			capacity_bytes: 500e9,
			capacity_events_s: 5000,
			environments: 3,
			tls_sha256: pinOf('sgp-2'),
			// Restarted a moment ago: its uploads wait for the control plane's check.
			health: health(12e9, 140, 86_200, null, { held: true }),
			last_seen_at: ago(35_000),
			created_at: ago(9 * DAY)
		},
		{
			id: uuid(),
			name: 'fra-1',
			url: 'https://10.8.1.4:7300',
			region: 'fra',
			state: 'down',
			capacity_bytes: 500e9,
			capacity_events_s: 5000,
			environments: 2,
			tls_sha256: pinOf('fra-1'),
			health: health(64e9, 0, 101_000, 'PutObject: connection reset by peer'),
			last_seen_at: ago(7 * 60_000),
			created_at: ago(30 * DAY)
		}
	];
	return shards;
}
function shardById(id: string): Shard {
	const shard = shardList().find((s) => s.id === id);
	return shard ?? fail(404, 'not_found');
}
/** A move goes copying → sealing → flipped a few seconds apart. */
function advance(p: Placement) {
	if (p.state !== 'moving' || p.moved_at === undefined) return;
	const t = Date.now() - p.moved_at;
	if (t > 3000) {
		const from = shardList().find((s) => s.id === p.shard_id);
		const to = shardList().find((s) => s.id === p.target_shard_id);
		if (from) from.environments = Math.max(0, from.environments - 1);
		if (to) to.environments++;
		p.shard_id = p.target_shard_id!;
		p.state = 'active';
		p.target_shard_id = null;
		p.phase = null;
		p.version++;
		delete p.moved_at;
	} else if (t > 1500) p.phase = 'sealing';
}
function placementOf(ctx: Ctx, environmentId: string): Placement {
	const env = ctx.db.environments.find((e) => e.id === environmentId);
	if (!env) fail(404, 'not_found');
	let p = placements.get(environmentId);
	if (!p) {
		if (env!.kind !== 'production') fail(404, 'not_found');
		p = {
			shard_id: shardList()[0].id,
			state: 'active',
			target_shard_id: null,
			phase: null,
			version: 1
		};
		placements.set(environmentId, p);
	}
	advance(p);
	return p;
}

export const analyticsV2Routes: [method: string, pattern: string, handler: Handler][] = [
	[
		'POST',
		'/v1/environments/:env/analytics/v2/query',
		ask((store, body, now) => run(store, body as Query, now))
	],
	[
		'POST',
		'/v1/environments/:env/analytics/v2/overview',
		ask((store, body, now) => {
			const small = analyticsV2Embedded();
			if (small && (body.filters as Filter[] | undefined)?.length) fail(501, 'not_supported');
			const base = {
				range: body.range,
				filters: body.filters as Filter[] | undefined,
				compare: body.compare as string | undefined
			};
			const answer = run(
				store,
				{
					...base,
					metrics: [
						'visitors',
						'sessions',
						'pageviews',
						'views_per_session',
						'bounce_rate',
						'session_seconds'
					],
					interval:
						spanOf(body.range, now).to - spanOf(body.range, now).from <= 2 * DAY ? 'hour' : 'day'
				},
				now
			);
			const top = (metrics: string[], dim: string, extra: Filter[] = []) =>
				(run(
					store,
					{
						range: body.range,
						metrics,
						dimensions: [dim],
						filters: [...((body.filters as Filter[]) ?? []), ...extra],
						limit: 10
					},
					now
				).rows as Row[]) ?? [];
			const pageviews = [{ field: 'name', op: 'eq', value: 'pageview' }];
			return {
				...answer,
				pages: top(['visitors', 'pageviews'], 'path', pageviews),
				entry_pages: top(['sessions', 'bounce_rate'], 'entry_page', pageviews),
				sources: top(['visitors', 'sessions'], 'referrer_source'),
				campaigns: top(['visitors'], 'utm_campaign', [{ field: 'utm_campaign', op: 'is_set' }]),
				countries: small ? [] : top(['visitors'], 'country'),
				devices: small ? [] : top(['visitors'], 'device'),
				browsers: small ? [] : top(['visitors'], 'browser'),
				operating_systems: small ? [] : top(['visitors'], 'os'),
				events: top(['events', 'visitors'], 'goal', [{ field: 'goal', op: 'is_set' }])
			};
		}, true)
	],
	['POST', '/v1/environments/:env/analytics/v2/funnel', ask(funnel)],
	['POST', '/v1/environments/:env/analytics/v2/retention', ask(retention)],
	['POST', '/v1/environments/:env/analytics/v2/paths', ask(paths)],
	[
		'GET',
		'/v1/environments/:env/analytics/v2/realtime',
		(ctx) => {
			open(ctx, true);
			return json(200, { ...realtime(), ...(analyticsV2Embedded() ? { countries: [] } : {}) });
		}
	],
	[
		'POST',
		'/v1/environments/:env/analytics/v2/sql',
		(ctx) => {
			const { store, project } = open(ctx);
			requireRole(ctx, project.workspace_id, 'developer');
			return json(200, sql(store, str(ctx.body, 'sql')));
		}
	],
	[
		'GET',
		'/v1/admin/analytics/shards',
		(ctx) => {
			requireOperator(ctx);
			if (!analyticsV2On() || analyticsV2Embedded()) fail(501, 'not_supported');
			for (const p of placements.values()) advance(p);
			return json(200, { data: shardList() });
		}
	],
	[
		'POST',
		'/v1/admin/analytics/shards',
		(ctx) => {
			requireOperator(ctx);
			const name = str(ctx.body, 'name');
			const url = str(ctx.body, 'url');
			if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(name))
				fail(422, 'validation_failed', [{ field: 'name', code: 'invalid_format' }]);
			if (!shardUrlOk(url))
				fail(422, 'validation_failed', [{ field: 'url', code: 'invalid_format' }]);
			const pin = ctx.body.tls_sha256;
			if (pin !== undefined && (typeof pin !== 'string' || !/^[0-9a-fA-F]{64}$/.test(pin)))
				fail(422, 'validation_failed', [{ field: 'tls_sha256', code: 'invalid_format' }]);
			if (shardList().some((s) => s.name === name)) fail(409, 'name_taken');
			const https = url.startsWith('https://');
			// The handshake: an address with "nothing" in it never answers.
			if (https && pin === undefined && url.includes('nothing'))
				fail(422, 'connection_check_failed');
			const shard: Shard = {
				id: uuid(),
				name,
				url,
				region: typeof ctx.body.region === 'string' ? ctx.body.region : '',
				state: 'active',
				capacity_bytes: Number(ctx.body.capacity_bytes),
				capacity_events_s: Number(ctx.body.capacity_events_s),
				environments: 0,
				tls_sha256: https ? (typeof pin === 'string' ? pin.toLowerCase() : pinOf(url)) : null,
				health: {},
				last_seen_at: null,
				created_at: new Date().toISOString()
			};
			shardList().push(shard);
			const token = url.startsWith('unix:') ? null : `oxa_shard_${uuid().replaceAll('-', '')}`;
			return json(201, { shard, token });
		}
	],
	[
		'PATCH',
		'/v1/admin/analytics/shards/:id',
		(ctx) => {
			requireOperator(ctx);
			const shard = shardById(ctx.params.id);
			const state = ctx.body.state;
			if (state === 'retired' && shard.environments > 0) fail(409, 'conflict');
			if (state === 'draining' || state === 'active' || state === 'retired') shard.state = state;
			if (typeof ctx.body.capacity_bytes === 'number')
				shard.capacity_bytes = ctx.body.capacity_bytes;
			if (typeof ctx.body.capacity_events_s === 'number')
				shard.capacity_events_s = ctx.body.capacity_events_s;
			// Draining hands every environment to the others (at once, in the mock).
			if (state === 'draining') {
				const other = shardList().find((s) => s.state === 'active' && s.id !== shard.id);
				if (other) {
					other.environments += shard.environments;
					shard.environments = 0;
				}
			}
			return json(200, shard);
		}
	],
	[
		'DELETE',
		'/v1/admin/analytics/shards/:id',
		(ctx) => {
			requireOperator(ctx);
			const shard = shardById(ctx.params.id);
			if (shard.environments > 0) fail(409, 'conflict');
			shards = shardList().filter((s) => s.id !== shard.id);
			return empty();
		}
	],
	[
		'POST',
		'/v1/admin/analytics/shards/:id/repin',
		(ctx) => {
			requireOperator(ctx);
			const shard = shardById(ctx.params.id);
			if (!shard.tls_sha256) fail(409, 'conflict');
			const pin = ctx.body.tls_sha256;
			if (pin !== undefined && (typeof pin !== 'string' || !/^[0-9a-fA-F]{64}$/.test(pin)))
				fail(422, 'validation_failed', [{ field: 'tls_sha256', code: 'invalid_format' }]);
			if (pin === undefined && shard.state === 'down') fail(422, 'connection_check_failed');
			// Read from the shard: the certificate of its rebuilt disk.
			shard.tls_sha256 =
				typeof pin === 'string' ? pin.toLowerCase() : pinOf(`${shard.name}:${Date.now()}`);
			return json(200, shard);
		}
	],
	[
		'POST',
		'/v1/admin/analytics/shards/:id/rebuild',
		(ctx) => {
			requireOperator(ctx);
			const shard = shardById(ctx.params.id);
			if (shard.state !== 'down') fail(409, 'conflict');
			const count = shard.environments;
			const other = shardList().find((s) => s.state === 'active');
			if (other) other.environments += count;
			shard.environments = 0;
			return json(202, { environments: count });
		}
	],
	[
		'GET',
		'/v1/admin/analytics/environments/:env',
		(ctx) => {
			requireOperator(ctx);
			const p = placementOf(ctx, ctx.params.env);
			const { moved_at: _, ...view } = p;
			return json(200, { environment_id: ctx.params.env, ...view });
		}
	],
	[
		'POST',
		'/v1/admin/analytics/environments/:env/move',
		(ctx) => {
			requireOperator(ctx);
			const p = placementOf(ctx, ctx.params.env);
			const target = shardById(str(ctx.body, 'shard_id'));
			if (p.state === 'moving' || target.id === p.shard_id || target.state !== 'active')
				fail(409, 'conflict');
			p.state = 'moving';
			p.target_shard_id = target.id;
			p.phase = 'copying';
			p.moved_at = Date.now();
			return json(202, {});
		}
	]
];
