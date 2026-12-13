// Analytics pillar (PRD: AN-01…AN-03): web analytics from the project's script plus the numbers
// the platform already knows from auth and billing. Typed by the iteration 7 contract draft.
import { draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { queryOptions } from '@tanstack/svelte-query';

type S = components['schemas'];
export type AnalyticsRange = S['AnalyticsRange'];
export type AnalyticsTotals = S['AnalyticsTotals'];
export type AnalyticsBreakdownRow = S['AnalyticsBreakdownRow'];
export type Analytics = S['Analytics'];
export type AnalyticsSettings = S['AnalyticsSettings'];

export const ANALYTICS_RANGES = ['24h', '7d', '30d', '90d'] as const satisfies AnalyticsRange[];

export const analyticsKeys = {
	all: (projectId: string) => ['project', projectId, 'analytics'] as const,
	range: (projectId: string, environmentId: string | undefined, range: AnalyticsRange) =>
		['project', projectId, 'analytics', environmentId ?? 'production', range] as const,
	settings: (projectId: string) => ['project', projectId, 'analytics', 'settings'] as const
};

/** Numbers of one environment; without one, the production environment's. */
export const analyticsQuery = (projectId: string, range: AnalyticsRange, environmentId?: string) =>
	queryOptions({
		queryKey: analyticsKeys.range(projectId, environmentId, range),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/analytics', {
					params: {
						path: { project_id: projectId },
						query: { range, ...(environmentId ? { environment_id: environmentId } : {}) }
					}
				})
			),
		staleTime: 60_000
	});

export const analyticsSettingsQuery = (projectId: string) =>
	queryOptions({
		queryKey: analyticsKeys.settings(projectId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/analytics/settings', {
					params: { path: { project_id: projectId } }
				})
			)
	});

export const updateAnalyticsSettings = (
	projectId: string,
	change: { enabled?: boolean; time_zone?: string; excluded_paths?: string[] }
) =>
	unwrap(
		draftApi.PATCH('/v1/projects/{project_id}/analytics/settings', {
			params: { path: { project_id: projectId } },
			body: change
		})
	);

/** Erases every count the project has collected; the project's name confirms it. */
export const eraseAnalytics = (projectId: string, confirmName: string) =>
	unwrap(
		draftApi.DELETE('/v1/projects/{project_id}/analytics', {
			params: { path: { project_id: projectId } },
			body: { confirm_name: confirmName }
		})
	);

/**
 * A path to leave out, as the server takes it: starts with `/`, at most 200 characters, no
 * control characters, and `*` only as the last character (a prefix: `/admin/*`).
 */
export function validExcludedPath(path: string): boolean {
	if (!path.startsWith('/') || path.length > 200) return false;
	// eslint-disable-next-line no-control-regex
	if (/[\u0000-\u001f\u007f-\u009f]/.test(path)) return false;
	const star = path.indexOf('*');
	return star === -1 || star === path.length - 1;
}
