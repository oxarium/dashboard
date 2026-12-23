/**
 * Webhook endpoints of an environment's backend, their delivery log and the project's signing
 * key, as the iteration 5 draft describes them (AU-07).
 */
import type {
	Webhook,
	WebhookDelivery,
	WebhookEvent,
	WebhookSigningKey
} from '#lib/features/webhooks/api.js';
import {
	empty,
	environmentById,
	fail,
	json,
	projectById,
	requireRole,
	validate,
	type Ctx,
	type Handler
} from './context';
import { randomToken, uuid, type MockDb } from './db';

export type MockWebhooks = { endpoints: Webhook[]; deliveries: WebhookDelivery[] };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const EVENTS: WebhookEvent[] = [
	'*',
	'user.created',
	'user.updated',
	'user.deleted',
	'user.banned',
	'user.unbanned',
	'user.disconnected'
];
const iso = (ago: number) => new Date(Date.now() - ago).toISOString();

function stateOf(db: MockDb, environmentId: string): MockWebhooks {
	db.webhooks ??= {};
	return (db.webhooks[environmentId] ??= { endpoints: [], deliveries: [] });
}

function newKey(ago = 0): WebhookSigningKey {
	return {
		key_id: `whk_${randomToken(8)}`,
		public_key: `${randomToken(42)}=`,
		created_at: iso(ago),
		retires_at: null
	};
}

/** Production's keys, or those all the project's previews share (`<project>/preview`). */
const keyName = (projectId: string, preview: boolean) =>
	preview ? `${projectId}/preview` : projectId;

function keysOf(db: MockDb, projectId: string, preview: boolean): WebhookSigningKey[] {
	db.webhook_keys ??= {};
	return (db.webhook_keys[keyName(projectId, preview)] ??= [newKey(30 * DAY)]);
}

function delivery(
	webhookId: string,
	event: string,
	subject: string | null,
	ago: number,
	extra: Partial<WebhookDelivery> = {}
): WebhookDelivery {
	return {
		id: uuid(Date.now() - ago),
		webhook_id: webhookId,
		event_id: `evt_${randomToken(10)}`,
		event,
		subject,
		status: 'delivered',
		attempts: 1,
		response_status: 200,
		duration_ms: 80 + Math.floor(Math.random() * 300),
		error: null,
		created_at: iso(ago),
		last_attempt_at: iso(ago),
		next_attempt_at: null,
		...extra
	};
}

/** Storefront's production backend listens; a second address has been failing. */
const LIMIT = 5;

export function seedDemoWebhooks(db: MockDb): void {
	db.webhooks = {};
	db.webhook_keys = {};
	const project = db.projects.find((p) => p.name === 'Storefront');
	const env = db.environments.find((e) => e.project_id === project?.id && e.kind === 'production');
	if (!project || !env) return;
	const state = stateOf(db, env.id);
	const people = (db.pillars?.[project.id]?.users ?? []).map((u) => u.email);
	const who = (i: number) => people[i % Math.max(people.length, 1)] ?? null;

	const main: Webhook = {
		id: uuid(Date.now() - 20 * DAY),
		environment_id: env.id,
		url: 'https://storefront.example.com/webhooks/oxarium',
		events: ['*'],
		enabled: true,
		disabled_reason: null,
		last_delivery: { status: 'delivered', at: iso(14 * MINUTE) },
		created_at: iso(20 * DAY)
	};
	const crm: Webhook = {
		id: uuid(Date.now() - 12 * DAY),
		environment_id: env.id,
		url: 'https://hooks.example.net/crm/oxarium',
		events: ['user.created', 'user.deleted'],
		enabled: false,
		disabled_reason: 'failing',
		last_delivery: { status: 'failed', at: iso(2 * DAY) },
		created_at: iso(12 * DAY)
	};
	state.endpoints.push(main, crm);

	const kinds = ['user.created', 'user.updated', 'user.created', 'user.banned', 'user.updated'];
	for (let i = 0; i < 34; i += 1) {
		const ago = 14 * MINUTE + i * i * 9 * MINUTE;
		state.deliveries.push(
			delivery(main.id, kinds[i % kinds.length] ?? 'user.created', who(i), ago)
		);
	}
	const second = state.deliveries[1];
	if (second)
		Object.assign(second, {
			status: 'retrying',
			attempts: 3,
			response_status: 503,
			next_attempt_at: new Date(Date.now() + 4 * MINUTE).toISOString()
		} satisfies Partial<WebhookDelivery>);
	const sixth = state.deliveries[5];
	if (sixth)
		Object.assign(sixth, {
			status: 'failed',
			attempts: 9,
			response_status: null,
			duration_ms: null,
			error: 'timeout'
		} satisfies Partial<WebhookDelivery>);
	// The newest paid payments were announced too (they show on the payment itself).
	const paid = (db.pillars?.[project.id]?.payments ?? []).filter((p) => p.paid_at).slice(0, 8);
	for (const payment of paid)
		state.deliveries.push(
			delivery(
				main.id,
				'payment.paid',
				payment.reference,
				Date.now() - Date.parse(payment.paid_at ?? payment.created_at)
			)
		);
	state.deliveries.sort((a, b) => b.created_at.localeCompare(a.created_at));
	for (let i = 0; i < 4; i += 1) {
		state.deliveries.push(
			delivery(crm.id, i % 2 ? 'user.deleted' : 'user.created', who(40 + i), (2 + i) * DAY, {
				status: 'failed',
				attempts: 9,
				response_status: null,
				duration_ms: null,
				error: 'connection_refused'
			})
		);
	}
}

/**
 * Like the server: reading endpoints and deliveries, a test and a redelivery are a developer's
 * everywhere; changing what a production backend is told is an admin's, a preview's a developer's.
 */
type Access = 'read' | 'deliver' | 'write';
function environment(ctx: Ctx, id: string, access: Access) {
	const { env, project } = environmentById(ctx, id);
	requireRole(
		ctx,
		project.workspace_id,
		access === 'write' && env.kind === 'production' ? 'admin' : 'developer'
	);
	return { env, project, state: stateOf(ctx.db, env.id) };
}

function endpoint(ctx: Ctx, access: Access) {
	for (const [environmentId, state] of Object.entries(ctx.db.webhooks ?? {})) {
		const item = state.endpoints.find((e) => e.id === ctx.params.webhook);
		if (item) return { item, ...environment(ctx, environmentId, access) };
	}
	return fail(404, 'not_found');
}

function urlRules(url: unknown): [string, boolean, string][] {
	let parsed: URL | undefined;
	try {
		parsed = typeof url === 'string' ? new URL(url) : undefined;
	} catch {
		parsed = undefined;
	}
	const host = parsed?.hostname ?? '';
	return [
		['url', typeof url === 'string' && url.length <= 500, 'too_long'],
		[
			'url',
			parsed?.protocol === 'https:' || (parsed?.protocol === 'http:' && host.endsWith('.internal')),
			'invalid_format'
		],
		['url', !/^(localhost$|127\.|10\.|192\.168\.|169\.254\.|\[)/.test(host), 'private_address']
	];
}

const eventRules = (events: unknown): [string, boolean, string][] => [
	[
		'events',
		Array.isArray(events) &&
			events.length > 0 &&
			events.every((event) => EVENTS.includes(event as WebhookEvent)),
		'invalid_format'
	]
];

export const webhookRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/environments/:environment/webhooks',
		(ctx) => {
			const { state, project, env } = environment(ctx, ctx.params.environment ?? '', 'read');
			return json(200, {
				data: state.endpoints,
				signing_keys: keysOf(ctx.db, project.id, env.kind !== 'production'),
				limits: { webhooks_per_environment: LIMIT }
			});
		}
	],
	[
		'POST',
		'/v1/environments/:environment/webhooks',
		(ctx) => {
			const { state, env } = environment(ctx, ctx.params.environment ?? '', 'write');
			const events = ctx.body.events ?? ['*'];
			validate([...urlRules(ctx.body.url), ...eventRules(events)]);
			if (state.endpoints.length >= LIMIT) fail(409, 'webhook_limit_reached');
			const created: Webhook = {
				id: uuid(),
				environment_id: env.id,
				url: String(ctx.body.url),
				events: events as WebhookEvent[],
				enabled: ctx.body.enabled !== false,
				disabled_reason: ctx.body.enabled === false ? 'by_user' : null,
				last_delivery: null,
				created_at: new Date().toISOString()
			};
			state.endpoints.push(created);
			return json(201, created);
		}
	],
	[
		'PATCH',
		'/v1/webhooks/:webhook',
		(ctx) => {
			const { item } = endpoint(ctx, 'write');
			validate([
				...(ctx.body.url === undefined ? [] : urlRules(ctx.body.url)),
				...(ctx.body.events === undefined ? [] : eventRules(ctx.body.events))
			]);
			if (typeof ctx.body.url === 'string') item.url = ctx.body.url;
			if (Array.isArray(ctx.body.events)) item.events = ctx.body.events as WebhookEvent[];
			if (typeof ctx.body.enabled === 'boolean') {
				item.enabled = ctx.body.enabled;
				item.disabled_reason = ctx.body.enabled ? null : 'by_user';
			}
			return json(200, item);
		}
	],
	[
		'DELETE',
		'/v1/webhooks/:webhook',
		(ctx) => {
			const { item, state } = endpoint(ctx, 'write');
			state.endpoints = state.endpoints.filter((e) => e.id !== item.id);
			state.deliveries = state.deliveries.filter((d) => d.webhook_id !== item.id);
			return empty();
		}
	],
	[
		'POST',
		'/v1/webhooks/:webhook/test',
		(ctx) => {
			const { item, state } = endpoint(ctx, 'deliver');
			// The demo's failing address keeps failing, so both outcomes can be seen.
			const down = item.url.includes('hooks.example.net');
			const sent = delivery(
				item.id,
				'webhook.test',
				null,
				0,
				down
					? {
							status: 'failed',
							response_status: null,
							duration_ms: null,
							error: 'connection_refused'
						}
					: {}
			);
			state.deliveries.unshift(sent);
			item.last_delivery = { status: sent.status, at: sent.created_at };
			return json(200, sent);
		}
	],
	[
		'GET',
		'/v1/webhooks/:webhook/deliveries',
		(ctx) => {
			const { item, state } = endpoint(ctx, 'read');
			const status = ctx.url.searchParams.get('status');
			const event = ctx.url.searchParams.get('event');
			const limit = Math.min(Number(ctx.url.searchParams.get('limit')) || 25, 100);
			const from = Number(ctx.url.searchParams.get('cursor')) || 0;
			const all = state.deliveries.filter(
				(d) =>
					d.webhook_id === item.id &&
					(!status || d.status === status) &&
					(!event || d.event === event)
			);
			return json(200, {
				data: all.slice(from, from + limit),
				next_cursor: from + limit < all.length ? String(from + limit) : null
			});
		}
	],
	[
		'POST',
		'/v1/webhook-deliveries/:delivery/redeliver',
		(ctx) => {
			for (const [environmentId, state] of Object.entries(ctx.db.webhooks ?? {})) {
				const item = state.deliveries.find((d) => d.id === ctx.params.delivery);
				if (!item) continue;
				environment(ctx, environmentId, 'deliver');
				const target = state.endpoints.find((e) => e.id === item.webhook_id);
				if (target && !target.enabled) return fail(409, 'conflict');
				const down = target?.url.includes('hooks.example.net') ?? false;
				item.attempts += 1;
				item.last_attempt_at = new Date().toISOString();
				item.next_attempt_at = null;
				item.status = down ? 'failed' : 'delivered';
				item.response_status = down ? null : 200;
				item.duration_ms = down ? null : 140;
				item.error = down ? 'connection_refused' : null;
				if (target) target.last_delivery = { status: item.status, at: item.last_attempt_at };
				return json(202, item);
			}
			return fail(404, 'not_found');
		}
	],
	[
		'POST',
		'/v1/projects/:project/webhook-signing-key/rotate',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			requireRole(ctx, project.workspace_id, 'admin');
			const kind = ctx.body.environment ?? 'production';
			validate([['environment', kind === 'production' || kind === 'preview', 'invalid_value']]);
			const preview = kind === 'preview';
			const current = keysOf(ctx.db, project.id, preview)[0];
			const keys = [
				newKey(),
				...(current ? [{ ...current, retires_at: new Date(Date.now() + DAY).toISOString() }] : [])
			];
			(ctx.db.webhook_keys ??= {})[keyName(project.id, preview)] = keys;
			return json(200, { signing_keys: keys });
		}
	]
];
