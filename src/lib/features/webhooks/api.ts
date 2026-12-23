import '#lib/features/enduser/errors.js';
import { draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

type S = components['schemas'];
export type Webhook = S['Webhook'];
export type NewWebhook = S['NewWebhook'];
export type WebhookUpdate = S['WebhookUpdate'];
export type WebhookEvent = S['WebhookEvent'];
export type WebhookDelivery = S['WebhookDelivery'];
export type WebhookDeliveryStatus = S['WebhookDeliveryStatus'];
export type WebhookSigningKey = S['WebhookSigningKey'];

/** An environment's backend is told at no more than this many addresses. */
/** Used until the list carries `limits.webhooks_per_environment` (announced for the draft). */
export const MAX_WEBHOOKS = 5;

/** How many endpoints an environment may have, from the list when it says so. */
export const webhookLimit = (list: object): number =>
	(list as { limits?: { webhooks_per_environment?: number } }).limits?.webhooks_per_environment ??
	MAX_WEBHOOKS;
/**
 * What can be subscribed to, by the pillar that sends it; `*` is all of it, also what comes
 * later. A group shows only where its pillar is on (`Meta.features`).
 */
export const WEBHOOK_EVENT_GROUPS = [
	{
		group: 'users',
		feature: 'auth',
		events: [
			'user.created',
			'user.updated',
			'user.deleted',
			'user.banned',
			'user.unbanned',
			'user.disconnected'
		]
	},
	{
		group: 'payments',
		feature: 'billing',
		events: [
			'payment.pending',
			'payment.awaiting_review',
			'payment.paid',
			'payment.failed',
			'payment.expired',
			'payment.refunded'
		]
	},
	{
		group: 'subscriptions',
		feature: 'billing',
		events: [
			'subscription.started',
			'subscription.renewed',
			'subscription.ending',
			'subscription.expired',
			'subscription.canceled'
		]
	},
	{ group: 'balances', feature: 'ledger', events: ['ledger.credited', 'ledger.debited'] },
	{
		group: 'databases',
		feature: 'databases',
		events: [
			'database.maintenance_imminent',
			'database.maintenance_done',
			'database.backup_verification_failed'
		]
	}
] as const satisfies readonly { group: string; feature: string; events: readonly WebhookEvent[] }[];

export const WEBHOOK_EVENTS: readonly WebhookEvent[] = WEBHOOK_EVENT_GROUPS.flatMap(
	(group) => group.events
);

/**
 * The events to save: the ones ticked in the dialog's order, then any the endpoint already had
 * that this dialog does not offer (a pillar turned off, a newer server), kept as they were.
 */
export function eventsToSave(chosen: readonly string[]): WebhookEvent[] {
	const known = WEBHOOK_EVENTS.filter((name) => chosen.includes(name));
	const kept = chosen.filter((name) => !(WEBHOOK_EVENTS as readonly string[]).includes(name));
	return [...known, ...(kept as WebhookEvent[])];
}

/** https, or plain http for a service of the same fleet (`*.internal`). No fragment. */
export function validWebhookUrl(value: string): boolean {
	try {
		const url = new URL(value);
		if (url.username || url.password || url.hash || value.includes('#')) return false;
		return (
			url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname.endsWith('.internal'))
		);
	} catch {
		return false;
	}
}

export const webhookKeys = {
	all: (environmentId: string) => ['environment', environmentId, 'webhooks'] as const,
	list: (environmentId: string) => ['environment', environmentId, 'webhooks', 'list'] as const,
	deliveries: (environmentId: string, webhookId: string, status?: WebhookDeliveryStatus) =>
		['environment', environmentId, 'webhooks', 'deliveries', webhookId, status ?? 'any'] as const
};

export const webhooksQuery = (environmentId: string) =>
	queryOptions({
		queryKey: webhookKeys.list(environmentId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/environments/{environment_id}/webhooks', {
					params: { path: { environment_id: environmentId } }
				})
			)
	});

export const createWebhook = (environmentId: string, webhook: NewWebhook) =>
	unwrap(
		draftApi.POST('/v1/environments/{environment_id}/webhooks', {
			params: { path: { environment_id: environmentId } },
			body: webhook
		})
	);

export const updateWebhook = (webhookId: string, change: WebhookUpdate) =>
	unwrap(
		draftApi.PATCH('/v1/webhooks/{webhook_id}', {
			params: { path: { webhook_id: webhookId } },
			body: change
		})
	);

export const deleteWebhook = (webhookId: string) =>
	unwrap(
		draftApi.DELETE('/v1/webhooks/{webhook_id}', { params: { path: { webhook_id: webhookId } } })
	);

/** Sends a signed `webhook.test` event now and answers with how it went. */
export const testWebhook = (webhookId: string) =>
	unwrap(
		draftApi.POST('/v1/webhooks/{webhook_id}/test', {
			params: { path: { webhook_id: webhookId } }
		})
	);

export const deliveriesQuery = (
	environmentId: string,
	webhookId: string,
	status?: WebhookDeliveryStatus
) =>
	infiniteQueryOptions({
		queryKey: webhookKeys.deliveries(environmentId, webhookId, status),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/webhooks/{webhook_id}/deliveries', {
					params: {
						path: { webhook_id: webhookId },
						query: {
							limit: 25,
							...(status ? { status } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: undefined as string | undefined,
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

/** The same event again, with the same event id, so a receiver can tell it has seen it. */
export const redeliver = (deliveryId: string) =>
	unwrap(
		draftApi.POST('/v1/webhook-deliveries/{delivery_id}/redeliver', {
			params: { path: { delivery_id: deliveryId } }
		})
	);

/** Production's key, or the one all the project's previews share. */
export const rotateSigningKey = (projectId: string, environment: 'production' | 'preview') =>
	unwrap(
		draftApi.POST('/v1/projects/{project_id}/webhook-signing-key/rotate', {
			params: { path: { project_id: projectId } },
			body: { environment }
		})
	);
