/**
 * Alerts of a workspace (rules, channels, what fired) and the platform's status page with its
 * incidents, as contract/insights.md describes them (OB-02, OB-03). Development only.
 *
 * `sessionStorage['oxarium-mock-alerts'] = '0'` is a server without alerts (./handlers, meta);
 * `sessionStorage['oxarium-mock-alerts'] = 'ledger'` adds a firing ledger alert, the one kind
 * that only a person closes; `'calm'` is a quiet day, every alert resolved (the README pictures).
 */
import type {
	Alert,
	AlertChannel,
	AlertChannelType,
	AlertRule,
	AlertRuleName
} from '#lib/features/alerts/api.js';
import type {
	ComponentName,
	ComponentStatus,
	IncidentState,
	PlatformStatus,
	StatusIncident
} from '#lib/features/status/api.js';
import {
	EMAIL,
	Problem,
	audit,
	empty,
	fail,
	json,
	paginate,
	requireOperator,
	requireRole,
	str,
	validate,
	workspaceById,
	type Ctx,
	type Handler
} from './context';
import { randomToken, uuid, type MockDb } from './db';
import { instanceSignIn } from './pillars';

export type MockAlerts = { alerts: Alert[]; rules: AlertRule[]; channels: AlertChannel[] };
export type MockStatus = { incidents: StatusIncident[] };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const iso = (ago: number) => new Date(Date.now() - ago).toISOString();

const RULES: AlertRuleName[] = [
	'deploy_failed',
	'error_spike',
	'webhook_failing',
	'crash_loop',
	'cron_failed',
	'database_failed',
	'sign_in_unavailable',
	'app_backup_late',
	'app_backup_damaged',
	'server_disk_low',
	'payment_connection_error',
	'domain_certificate',
	'ledger_integrity_failed'
];
const CHANNEL_NAME: Record<AlertChannelType, string> = {
	email: 'Email',
	telegram: 'Telegram',
	discord: 'Discord',
	slack: 'Slack',
	webhook: 'Webhook'
};
/** A channel that has had no trouble and only hears of alerts. */
const QUIET = { url_hint: null, deployments: false, approvals: false, last_error: null } as const;
/** As the server shows an address: the host, and the end of the secret part. */
const hint = (url: string) => `${new URL(url).hostname}/…${url.slice(-4)}`;
const INCIDENT_STATES: IncidentState[] = ['investigating', 'identified', 'monitoring', 'resolved'];
const COMPONENTS: ComponentName[] = [
	'api',
	'database_routing',
	'app_routing',
	'builds',
	'auth',
	'payments'
];

function seed(db: MockDb, workspaceId: string): MockAlerts {
	const projects = db.projects.filter((p) => p.workspace_id === workspaceId);
	const production = (name: string) => {
		const project = projects.find((p) => p.name === name) ?? projects[0];
		const env = db.environments.find(
			(e) => e.project_id === project?.id && e.kind === 'production'
		);
		return { project_id: project?.id ?? null, environment_id: env?.id ?? null };
	};
	const alert = (
		rule: AlertRuleName,
		target: Pick<Alert['target'], 'type' | 'name'>,
		project: string,
		summary: string,
		details: Record<string, unknown>,
		started: number,
		lasted: number | null
	): Alert => ({
		id: uuid(Date.now() - started),
		workspace_id: workspaceId,
		rule,
		status: lasted === null ? 'firing' : 'resolved',
		target: { ...target, id: uuid(Date.now() - started - DAY), ...production(project) },
		summary,
		details,
		started_at: iso(started),
		resolved_at: lasted === null ? null : iso(started - lasted)
	});
	const alerts = projects.length
		? [
				alert(
					'webhook_failing',
					{ type: 'webhook', name: 'https://api.checkout.example' },
					'Checkout',
					'The last 10 deliveries to https://api.checkout.example failed',
					{ disabled: false, failing_since: iso(40 * MINUTE) },
					38 * MINUTE,
					null
				),
				alert(
					'error_spike',
					{ type: 'service', name: 'api' },
					'Checkout',
					'api answered 9% 5xx (212 of 2356 requests) in 5 minutes',
					{ requests: 2356, errors_5xx: 212, minutes: 5 },
					21 * HOUR,
					31 * MINUTE
				),
				alert(
					'deploy_failed',
					{ type: 'deployment', name: 'production' },
					'Search',
					'Deployment #41 of Search failed',
					{ number: 41, reason: 'build_failed' },
					2 * DAY,
					14 * MINUTE
				),
				alert(
					'domain_certificate',
					{ type: 'domain', name: 'toko.acme.example' },
					'Storefront',
					'The certificate of toko.acme.example expires in 9 days',
					{ not_after: iso(-9 * DAY) },
					4 * DAY,
					3 * HOUR
				),
				alert(
					'database_failed',
					{ type: 'database', name: 'p7c2m9x4b1qd' },
					'Billing API',
					'Database p7c2m9x4b1qd has no backup newer than 26 hours',
					{ status: 'ready', last_backup_at: iso(7 * DAY + 27 * HOUR) },
					6 * DAY,
					2 * HOUR
				)
			]
		: [];
	return {
		alerts,
		rules: RULES.map((rule): AlertRule => ({
			rule,
			enabled: true,
			locked: rule === 'ledger_integrity_failed',
			thresholds:
				rule === 'error_spike'
					? { error_rate: 0.05, min_errors: 20 }
					: rule === 'server_disk_low'
						? { used: 0.85 }
						: {}
		})),
		channels: [
			{
				id: uuid(Date.now() - 30 * DAY),
				workspace_id: workspaceId,
				type: 'email',
				name: 'Team',
				status: 'active',
				enabled: true,
				addresses: null,
				chat_title: null,
				link_url: null,
				link_expires_at: null,
				...QUIET,
				rules: null,
				project_ids: null,
				created_at: iso(30 * DAY)
			},
			{
				id: uuid(Date.now() - 12 * DAY),
				workspace_id: workspaceId,
				type: 'telegram',
				name: 'On call',
				status: 'active',
				enabled: true,
				addresses: null,
				chat_title: 'Acme on call',
				link_url: null,
				link_expires_at: null,
				...QUIET,
				rules: ['deploy_failed', 'error_spike', 'crash_loop', 'database_failed'],
				project_ids: null,
				created_at: iso(12 * DAY)
			},
			{
				id: uuid(Date.now() - 5 * DAY),
				workspace_id: workspaceId,
				type: 'discord',
				name: '#deploys',
				status: 'active',
				enabled: true,
				addresses: null,
				chat_title: null,
				link_url: null,
				link_expires_at: null,
				...QUIET,
				url_hint: 'discord.com/…x7Qa',
				deployments: true,
				rules: ['deploy_failed', 'cron_failed'],
				project_ids: null,
				created_at: iso(5 * DAY)
			}
		]
	};
}

function stateOf(db: MockDb, workspaceId: string): MockAlerts {
	db.alerts ??= {};
	const state = (db.alerts[workspaceId] ??= seed(db, workspaceId));
	const flag =
		typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oxarium-mock-alerts');
	if (flag === 'calm')
		for (const alert of state.alerts)
			if (alert.status === 'firing') {
				alert.status = 'resolved';
				alert.resolved_at = iso(5 * MINUTE);
			}
	const wanted = flag === 'ledger';
	if (wanted && !state.alerts.some((a) => a.rule === 'ledger_integrity_failed')) {
		state.alerts.push({
			id: uuid(Date.now() - 3 * HOUR),
			workspace_id: workspaceId,
			rule: 'ledger_integrity_failed',
			status: 'firing',
			target: {
				type: 'ledger',
				id: 'credits',
				name: 'credits',
				project_id: null,
				environment_id: null
			},
			summary: 'The ledger credits does not add up: its balances differ from its entries',
			details: { checked_at: iso(3 * HOUR) },
			started_at: iso(3 * HOUR),
			resolved_at: null
		});
	}
	return state;
}

/** How many alerts fire in a workspace, for its summary. */
// Messages a workspace makes the installation send on demand (insights.md "Alerts"): 20 at once,
// then one every 3 minutes. Kept in memory: a reload starts a full bucket, like a new day.
// sessionStorage['oxarium-mock-alert-messages'] sets how many are left (tests).
const BUCKET = 20;
const REFILL_S = 180;
const buckets = new Map<string, { left: number; at: number }>();

function spendMessages(workspaceId: string, count: number): void {
	const now = Date.now();
	const forced =
		typeof sessionStorage === 'undefined'
			? null
			: sessionStorage.getItem('oxarium-mock-alert-messages');
	const bucket = buckets.get(workspaceId) ?? { left: BUCKET, at: now };
	if (forced !== null) bucket.left = Number(forced);
	else {
		const gained = Math.floor((now - bucket.at) / (REFILL_S * 1000));
		if (gained > 0) {
			bucket.left = Math.min(BUCKET, bucket.left + gained);
			bucket.at += gained * REFILL_S * 1000;
		}
	}
	buckets.set(workspaceId, bucket);
	if (bucket.left < count)
		throw new Problem(429, 'rate_limited', undefined, undefined, {
			'retry-after': String((count - bucket.left) * REFILL_S)
		});
	bucket.left -= count;
}

export const firingAlerts = (db: MockDb, workspaceId: string): number =>
	stateOf(db, workspaceId).alerts.filter((a) => a.status === 'firing').length;

const signingKey = () => `whsec_${randomToken(32)}`;

/** Channels and changes to rules are for admins who are people, never for a token. */
function admin(ctx: Ctx, workspaceId: string): void {
	requireRole(ctx, workspaceId, 'admin');
	if (ctx.principal?.kind !== 'account') fail(403, 'forbidden');
}

function channelOr404(ctx: Ctx): { state: MockAlerts; channel: AlertChannel } {
	for (const state of Object.values(ctx.db.alerts ?? {})) {
		const channel = state.channels.find((c) => c.id === ctx.params.channel);
		if (channel) {
			admin(ctx, channel.workspace_id);
			return { state, channel };
		}
	}
	return fail(404, 'not_found');
}

/** `null` is everything; a list is checked name by name. */
function wanted<T extends string>(value: unknown, known: readonly T[]): T[] | null | undefined {
	if (value === null) return null;
	if (!Array.isArray(value)) return undefined;
	return value.every((item) => known.includes(item as T)) ? (value as T[]) : undefined;
}

// ------------------------------------------------------------------ status page

const DAYS = 90;

/** The worst a component was on each of the last 90 days; two had a bad day. */
function history(name: ComponentName): PlatformStatus['components'][number]['history'] {
	const bad: Partial<Record<ComponentName, Record<number, ComponentStatus>>> = {
		builds: { 12: 'degraded', 13: 'degraded' },
		database_routing: { 47: 'outage' }
	};
	return Array.from({ length: DAYS }, (_, index) => {
		const ago = DAYS - 1 - index;
		return {
			day: new Date(Date.now() - ago * DAY).toISOString().slice(0, 10),
			status: bad[name]?.[ago] ?? 'operational'
		};
	});
}

function statusOf(db: MockDb): MockStatus {
	return (db.status ??= { incidents: [] });
}

function platformStatus(db: MockDb): PlatformStatus {
	const open = statusOf(db).incidents.filter((incident) => incident.status !== 'resolved');
	const away = instanceSignIn(db).unavailable[0];
	const components: PlatformStatus['components'] = COMPONENTS.map((name) => {
		const broken = name === 'auth' && away !== undefined;
		return {
			name,
			region: null,
			status: broken ? 'outage' : 'operational',
			since: broken ? away.since : null,
			history: history(name)
		};
	});
	return {
		updated_at: new Date().toISOString(),
		status: away ? 'outage' : 'operational',
		components,
		incidents: open
	};
}

export const alertRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/workspaces/:workspace/alerts',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'viewer');
			const status = ctx.url.searchParams.get('status');
			const project = ctx.url.searchParams.get('project_id');
			const items = stateOf(ctx.db, ws.id)
				.alerts.filter((a) => !status || a.status === status)
				.filter((a) => !project || a.target.project_id === project)
				.sort(
					(a, b) =>
						Number(b.status === 'firing') - Number(a.status === 'firing') ||
						b.started_at.localeCompare(a.started_at)
				);
			return json(200, paginate(ctx, items));
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/alerts/:alert/acknowledge',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			admin(ctx, ws.id);
			const alert = stateOf(ctx.db, ws.id).alerts.find((a) => a.id === ctx.params.alert);
			if (!alert) return fail(404, 'not_found');
			if (alert.rule !== 'ledger_integrity_failed' || alert.status !== 'firing')
				return fail(409, 'conflict');
			alert.status = 'resolved';
			alert.resolved_at = new Date().toISOString();
			audit(ctx, ws.id, 'alert.acknowledged', {
				type: 'alert',
				id: alert.id,
				name: alert.target.name
			});
			return json(200, alert);
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/alert-rules',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'viewer');
			return json(200, { data: stateOf(ctx.db, ws.id).rules });
		}
	],
	[
		'PUT',
		'/v1/workspaces/:workspace/alert-rules',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			admin(ctx, ws.id);
			const state = stateOf(ctx.db, ws.id);
			const changes = Array.isArray(ctx.body.data)
				? (ctx.body.data as { rule?: string; enabled?: unknown; thresholds?: unknown }[])
				: [];
			for (const change of changes) {
				const rule = state.rules.find((r) => r.rule === change.rule);
				if (!rule) return fail(422, 'validation_failed', [{ field: 'rule', code: 'unknown' }]);
				if (rule.locked && change.enabled === false)
					return fail(422, 'validation_failed', [{ field: 'enabled', code: 'locked' }]);
				const thresholds = (change.thresholds ?? {}) as Record<string, unknown>;
				const limits: Partial<Record<AlertRuleName, Record<string, [number, number]>>> = {
					error_spike: { error_rate: [0.001, 1], min_errors: [1, 1_000_000] },
					server_disk_low: { used: [0.5, 0.98] }
				};
				for (const [name, value] of Object.entries(thresholds)) {
					const limit = limits[rule.rule]?.[name];
					if (!limit)
						return fail(422, 'validation_failed', [
							{ field: `thresholds.${name}`, code: 'unknown' }
						]);
					if (typeof value !== 'number' || value < limit[0] || value > limit[1])
						return fail(422, 'validation_failed', [
							{ field: `thresholds.${name}`, code: 'out_of_range' }
						]);
				}
			}
			for (const change of changes) {
				const rule = state.rules.find((r) => r.rule === change.rule)!;
				if (typeof change.enabled === 'boolean') rule.enabled = change.enabled;
				Object.assign(rule.thresholds, change.thresholds ?? {});
			}
			audit(ctx, ws.id, 'alert_rules.updated', null);
			return json(200, { data: state.rules });
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/alert-channels',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			admin(ctx, ws.id);
			return json(200, { data: stateOf(ctx.db, ws.id).channels, telegram_available: true });
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/alert-channels',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			admin(ctx, ws.id);
			const state = stateOf(ctx.db, ws.id);
			const type = str(ctx.body, 'type') as AlertChannelType;
			const url = str(ctx.body, 'url').trim();
			const addressed = type !== 'email' && type !== 'telegram';
			const name = str(ctx.body, 'name').trim();
			const addresses = Array.isArray(ctx.body.addresses) ? (ctx.body.addresses as unknown[]) : [];
			validate([
				['type', type in CHANNEL_NAME, 'invalid'],
				['url', !addressed || url.startsWith('https://'), 'invalid_format'],
				['type', state.channels.length < 10, 'limit_reached'],
				['name', name.length <= 60, 'too_long'],
				['addresses', addresses.length <= 10, 'too_many'],
				[
					'addresses',
					addresses.every((a) => typeof a === 'string' && EMAIL.test(a)),
					'invalid_format'
				]
			]);
			const telegram = type === 'telegram';
			const listed = type === 'email' && addresses.length > 0;
			if (listed) spendMessages(ws.id, addresses.length);
			const channel: AlertChannel = {
				id: uuid(),
				workspace_id: ws.id,
				type,
				name: name || (type === 'email' && !listed ? 'Owners and admins' : CHANNEL_NAME[type]),
				// A listed address confirms by a link, a chat by the bot: both wait for a person.
				status: telegram || listed ? 'pending' : 'active',
				enabled: true,
				addresses: listed ? (addresses as string[]) : null,
				chat_title: null,
				link_url: telegram ? `https://t.me/oxarium_bot?start=${randomToken(12)}` : null,
				link_expires_at: telegram ? new Date(Date.now() + 10 * MINUTE).toISOString() : null,
				...QUIET,
				url_hint: addressed ? hint(url) : null,
				deployments: ctx.body.deployments === true,
				approvals: ctx.body.approvals === true,
				rules: wanted(ctx.body.rules, RULES) ?? null,
				project_ids: null,
				created_at: new Date().toISOString()
			};
			state.channels.push(channel);
			audit(ctx, ws.id, 'alert_channel.created', {
				type: 'alert_channel',
				id: channel.id,
				name: channel.name
			});
			// The key of its signatures is in this answer and nowhere else.
			return json(201, type === 'webhook' ? { ...channel, secret: signingKey() } : channel);
		}
	],
	[
		'PATCH',
		'/v1/alert-channels/:channel',
		(ctx) => {
			const { channel } = channelOr404(ctx);
			const { body } = ctx;
			if (typeof body.name === 'string') {
				const name = body.name.trim();
				validate([
					['name', name.length > 0, 'required'],
					['name', name.length <= 60, 'too_long']
				]);
				channel.name = name;
			}
			if (typeof body.enabled === 'boolean') channel.enabled = body.enabled;
			if (typeof body.deployments === 'boolean') channel.deployments = body.deployments;
			if (typeof body.approvals === 'boolean') channel.approvals = body.approvals;
			if (typeof body.url === 'string') {
				validate([['url', body.url.startsWith('https://'), 'invalid_format']]);
				channel.url_hint = hint(body.url);
				channel.status = 'active';
				channel.last_error = null;
			}
			if ('rules' in body) {
				const rules = wanted(body.rules, RULES);
				validate([['rules', rules !== undefined, 'invalid']]);
				channel.rules = rules ?? null;
			}
			if ('project_ids' in body) {
				const known = ctx.db.projects
					.filter((p) => p.workspace_id === channel.workspace_id)
					.map((p) => p.id);
				const projects = wanted(body.project_ids, known);
				validate([['project_ids', projects !== undefined, 'invalid']]);
				channel.project_ids = projects ?? null;
			}
			audit(ctx, channel.workspace_id, 'alert_channel.updated', {
				type: 'alert_channel',
				id: channel.id,
				name: channel.name
			});
			return json(200, channel);
		}
	],
	[
		'DELETE',
		'/v1/alert-channels/:channel',
		(ctx) => {
			const { state, channel } = channelOr404(ctx);
			state.channels = state.channels.filter((c) => c.id !== channel.id);
			audit(ctx, channel.workspace_id, 'alert_channel.deleted', {
				type: 'alert_channel',
				id: channel.id,
				name: channel.name
			});
			return empty();
		}
	],
	[
		'POST',
		'/v1/alert-channels/:channel/secret',
		(ctx) => {
			const { channel } = channelOr404(ctx);
			if (channel.type !== 'webhook') fail(409, 'conflict');
			audit(ctx, channel.workspace_id, 'alert_channel.secret_rotated', {
				type: 'alert_channel',
				id: channel.id,
				name: channel.name
			});
			return json(200, { secret: signingKey() });
		}
	],
	[
		'POST',
		'/v1/alert-channels/:channel/test',
		(ctx) => {
			const { channel } = channelOr404(ctx);
			spendMessages(channel.workspace_id, 1);
			// An address that ends in "gone" is one that its service no longer knows.
			if (channel.url_hint?.endsWith('gone')) {
				channel.status = 'failing';
				channel.last_error = { code: 'gone', status: 404, at: new Date().toISOString() };
				return json(200, { delivered: false, error: 'HTTP 404' });
			}
			// Nothing reaches a chat or an address that has not confirmed yet.
			return json(
				200,
				channel.status === 'pending'
					? { delivered: false, error: 'not_confirmed' }
					: { delivered: true, error: null }
			);
		}
	],

	// ---------------------------------------------------------------- status page (OB-03)
	['GET', '/v1/status', (ctx) => json(200, platformStatus(ctx.db))],
	[
		'POST',
		'/v1/admin/status/incidents',
		(ctx) => {
			requireOperator(ctx);
			const title = str(ctx.body, 'title').trim();
			const message = str(ctx.body, 'message').trim();
			const status = str(ctx.body, 'status') as IncidentState;
			const components = wanted(ctx.body.components, COMPONENTS);
			validate([
				['title', title.length > 0, 'required'],
				['title', title.length <= 120, 'too_long'],
				['components', Boolean(components && components.length > 0), 'required'],
				['status', INCIDENT_STATES.includes(status), 'invalid'],
				['message', message.length > 0, 'required'],
				['message', message.length <= 1000, 'too_long']
			]);
			const at = new Date().toISOString();
			const incident: StatusIncident = {
				id: uuid(),
				title,
				components: components!,
				status,
				started_at: at,
				resolved_at: status === 'resolved' ? at : null,
				updates: [{ at, status, message }]
			};
			statusOf(ctx.db).incidents.unshift(incident);
			audit(ctx, null, 'status.incident_opened', {
				type: 'status_incident',
				id: incident.id,
				name: title
			});
			return json(201, incident);
		}
	],
	[
		'POST',
		'/v1/admin/status/incidents/:incident/updates',
		(ctx) => {
			requireOperator(ctx);
			const incident = statusOf(ctx.db).incidents.find((i) => i.id === ctx.params.incident);
			if (!incident) return fail(404, 'not_found');
			if (incident.status === 'resolved') return fail(409, 'conflict');
			const message = str(ctx.body, 'message').trim();
			const status = str(ctx.body, 'status') as IncidentState;
			validate([
				['status', INCIDENT_STATES.includes(status), 'invalid'],
				['message', message.length > 0, 'required'],
				['message', message.length <= 1000, 'too_long']
			]);
			const at = new Date().toISOString();
			incident.status = status;
			incident.updates.push({ at, status, message });
			if (status === 'resolved') incident.resolved_at = at;
			audit(ctx, null, 'status.incident_updated', {
				type: 'status_incident',
				id: incident.id,
				name: incident.title
			});
			return json(200, incident);
		}
	]
];
