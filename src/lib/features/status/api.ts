import { draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { queryOptions } from '@tanstack/svelte-query';

type S = components['schemas'];
export type PlatformStatus = S['PlatformStatus'];
export type StatusIncident = S['StatusIncident'];
export type NewStatusIncident = S['NewStatusIncident'];
export type IncidentState = S['StatusIncidentState'];
export type ComponentName = S['StatusComponentName'];
export type ComponentStatus = PlatformStatus['status'];

/** An incident goes through these, in this order; `resolved` closes it. */
export const INCIDENT_STATES: readonly IncidentState[] = [
	'investigating',
	'identified',
	'monitoring',
	'resolved'
];

export const statusKey = ['platform', 'status'] as const;

/**
 * What the public status page shows. The control plane reads its components every 30 s. The
 * answer may be cached for 10 s (it serves the public page); an operator who has just opened
 * an incident must see it, so this read goes past the browser's cache.
 */
export const statusQuery = () =>
	queryOptions({
		queryKey: statusKey,
		queryFn: () => unwrap(draftApi.GET('/v1/status', { cache: 'no-store' })),
		refetchInterval: 30_000,
		refetchIntervalInBackground: false
	});

export function openIncident(body: NewStatusIncident): Promise<StatusIncident> {
	return unwrap(draftApi.POST('/v1/admin/status/incidents', { body }));
}

export function addIncidentUpdate(
	incidentId: string,
	body: { status: IncidentState; message: string }
): Promise<StatusIncident> {
	return unwrap(
		draftApi.POST('/v1/admin/status/incidents/{incident_id}/updates', {
			params: { path: { incident_id: incidentId } },
			body
		})
	);
}
