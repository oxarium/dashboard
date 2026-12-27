import { draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

type S = components['schemas'];
export type Alert = S['Alert'];
export type AlertRule = S['AlertRule'];
export type AlertRuleName = S['AlertRuleName'];
export type AlertChannel = S['AlertChannel'];
export type AlertChannelType = S['AlertChannelType'];
export type NewAlertChannel = S['NewAlertChannel'];

export type RuleGroup = 'compute' | 'infrastructure' | 'payments';
/** The fixed rules by what they watch over. A server lists those that fit it. */
export const RULE_GROUPS: Record<RuleGroup, readonly AlertRuleName[]> = {
	compute: ['deploy_failed', 'error_spike', 'crash_loop', 'cron_failed'],
	infrastructure: [
		'database_failed',
		'sign_in_unavailable',
		'app_backup_late',
		'app_backup_damaged',
		'server_disk_low',
		'domain_certificate'
	],
	payments: ['webhook_failing', 'payment_connection_error', 'ledger_integrity_failed']
};
export const RULES: readonly AlertRuleName[] = Object.values(RULE_GROUPS).flat();

/** A workspace may send its alerts to this many places. */
export const MAX_CHANNELS = 10;

export const alertKeys = {
	all: (workspaceId: string) => ['workspace', workspaceId, 'alerts'] as const,
	list: (workspaceId: string) => ['workspace', workspaceId, 'alerts', 'list'] as const,
	rules: (workspaceId: string) => ['workspace', workspaceId, 'alerts', 'rules'] as const,
	channels: (workspaceId: string) => ['workspace', workspaceId, 'alerts', 'channels'] as const
};

/** Firing first, then newest. Asked again every half minute: an alert resolves by itself. */
export const alertsQuery = (workspaceId: string) =>
	infiniteQueryOptions({
		queryKey: alertKeys.list(workspaceId),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/alerts', {
					params: {
						path: { workspace_id: workspaceId },
						query: { limit: 50, ...(pageParam ? { cursor: pageParam } : {}) }
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined,
		refetchInterval: 30_000,
		refetchIntervalInBackground: false
	});

export function acknowledgeAlert(workspaceId: string, alertId: string): Promise<Alert> {
	return unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/alerts/{alert_id}/acknowledge', {
			params: { path: { workspace_id: workspaceId, alert_id: alertId } }
		})
	);
}

export const rulesQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: alertKeys.rules(workspaceId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/workspaces/{workspace_id}/alert-rules', {
						params: { path: { workspace_id: workspaceId } }
					})
				)
			).data
	});

export async function updateRule(
	workspaceId: string,
	change: { rule: AlertRuleName; enabled?: boolean; thresholds?: Record<string, number> }
): Promise<AlertRule[]> {
	return (
		await unwrap(
			draftApi.PUT('/v1/workspaces/{workspace_id}/alert-rules', {
				params: { path: { workspace_id: workspaceId } },
				body: { data: [change] }
			})
		)
	).data;
}

export const channelsQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: alertKeys.channels(workspaceId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/alert-channels', {
					params: { path: { workspace_id: workspaceId } }
				})
			)
	});

export function createChannel(workspaceId: string, body: NewAlertChannel): Promise<AlertChannel> {
	return unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/alert-channels', {
			params: { path: { workspace_id: workspaceId } },
			body
		})
	);
}

export function updateChannel(
	channelId: string,
	body: {
		name?: string;
		enabled?: boolean;
		url?: string;
		deployments?: boolean;
		approvals?: boolean;
		rules?: AlertRuleName[] | null;
		project_ids?: string[] | null;
	}
): Promise<AlertChannel> {
	return unwrap(
		draftApi.PATCH('/v1/alert-channels/{channel_id}', {
			params: { path: { channel_id: channelId } },
			body
		})
	);
}

/** Another key for a webhook's signatures. This answer is the only place it stands in. */
export async function renewSecret(channelId: string): Promise<string> {
	return (
		await unwrap(
			draftApi.POST('/v1/alert-channels/{channel_id}/secret', {
				params: { path: { channel_id: channelId } }
			})
		)
	).secret;
}

export async function removeChannel(channelId: string): Promise<void> {
	await unwrap(
		draftApi.DELETE('/v1/alert-channels/{channel_id}', {
			params: { path: { channel_id: channelId } }
		})
	);
}

export function testChannel(
	channelId: string
): Promise<{ delivered: boolean; error: string | null }> {
	return unwrap(
		draftApi.POST('/v1/alert-channels/{channel_id}/test', {
			params: { path: { channel_id: channelId } }
		})
	);
}
