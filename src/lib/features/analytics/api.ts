// Analytics pillar (PRD: AN-01…AN-03): web analytics from the project's script plus the numbers
// the platform already knows from auth and billing. Proposed API, not in the contract yet.
import { preview } from '#lib/api/preview.js';
import { queryOptions } from '@tanstack/svelte-query';

export type AnalyticsRange = '24h' | '7d' | '30d';
export const ANALYTICS_RANGES = ['24h', '7d', '30d'] as const;

export type AnalyticsTotals = {
	visitors: number;
	pageviews: number;
	new_users: number;
	active_users: number;
	revenue: number;
	/** Paying visitors / visitors, 0…1. */
	conversion: number;
};

export type Analytics = {
	range: AnalyticsRange;
	currency: string;
	/** False until the first event arrives from the project's script. */
	receiving: boolean;
	/** The tag to put on the site. */
	script_url: string;
	/** Buckets oldest first: hours for 24h, days otherwise. */
	series: { at: string; visitors: number; pageviews: number }[];
	totals: AnalyticsTotals;
	/** The same length of time right before this range. */
	previous: AnalyticsTotals;
	pages: { path: string; visitors: number }[];
	referrers: { source: string; visitors: number }[];
	campaigns: { name: string; visitors: number }[];
};

export const analyticsKeys = {
	range: (projectId: string, range: AnalyticsRange) =>
		['project', projectId, 'analytics', range] as const
};

export const analyticsQuery = (projectId: string, range: AnalyticsRange) =>
	queryOptions({
		queryKey: analyticsKeys.range(projectId, range),
		queryFn: () => preview.get<Analytics>(`/v1/projects/${projectId}/analytics`, { range }),
		staleTime: 60_000
	});
