import { m } from '#lib/paraglide/messages.js';
import type { Dimension, FilterOp, Metric, PathNode, RangeKey, V2Filter } from './api';

export const RANGE_LABEL: Record<RangeKey, () => string> = {
	'24h': m.analytics_range_24h,
	'7d': m.analytics_range_7d,
	'30d': m.analytics_range_30d,
	'90d': m.analytics_range_90d,
	'12mo': m.av2_range_12mo
};

export const DIMENSION_LABEL: Record<Dimension, () => string> = {
	name: m.av2_dim_name,
	path: m.av2_dim_path,
	entry_page: m.av2_dim_entry_page,
	exit_page: m.av2_dim_exit_page,
	host: m.av2_dim_host,
	title: m.av2_dim_title,
	referrer_source: m.av2_dim_referrer_source,
	referrer_host: m.av2_dim_referrer_host,
	utm_source: m.av2_dim_utm_source,
	utm_medium: m.av2_dim_utm_medium,
	utm_campaign: m.av2_dim_utm_campaign,
	utm_term: m.av2_dim_utm_term,
	utm_content: m.av2_dim_utm_content,
	country: m.av2_dim_country,
	region: m.av2_dim_region,
	city: m.av2_dim_city,
	language: m.av2_dim_language,
	device: m.av2_dim_device,
	browser: m.av2_dim_browser,
	browser_version: m.av2_dim_browser_version,
	os: m.av2_dim_os,
	os_version: m.av2_dim_os_version,
	screen: m.av2_dim_screen,
	source: m.av2_dim_source,
	goal: m.av2_dim_goal,
	hour_of_day: m.av2_dim_hour_of_day,
	day_of_week: m.av2_dim_day_of_week
};

export const METRIC_LABEL: Record<Metric, () => string> = {
	visitors: m.analytics_visitors,
	sessions: m.av2_metric_sessions,
	pageviews: m.analytics_pageviews,
	events: m.av2_metric_events,
	views_per_session: m.av2_metric_views_per_session,
	bounce_rate: m.av2_metric_bounce_rate,
	engaged_seconds: m.av2_metric_engaged_seconds,
	session_seconds: m.av2_metric_session_seconds,
	users: m.av2_metric_users,
	revenue: m.analytics_revenue,
	purchases: m.av2_metric_purchases,
	lcp_p75: m.av2_metric_lcp_p75,
	inp_p75: m.av2_metric_inp_p75,
	cls_p75: m.av2_metric_cls_p75,
	ttfb_p75: m.av2_metric_ttfb_p75
};

export const OP_LABEL: Record<FilterOp, () => string> = {
	eq: m.av2_op_eq,
	neq: m.av2_op_neq,
	in: m.av2_op_in,
	not_in: m.av2_op_not_in,
	contains: m.av2_op_contains,
	not_contains: m.av2_op_not_contains,
	starts_with: m.av2_op_starts_with,
	gt: m.av2_op_gt,
	lt: m.av2_op_lt,
	is_set: m.av2_op_is_set,
	is_not_set: m.av2_op_is_not_set
};

/** A field's name: a dimension's label, or a custom property's own key. */
export function fieldLabel(field: string): string {
	if (field.startsWith('prop:')) return field.slice(5);
	return (DIMENSION_LABEL as Record<string, () => string>)[field]?.() ?? field;
}

export function metricLabel(metric: string): string {
	return (METRIC_LABEL as Record<string, () => string>)[metric]?.() ?? metric;
}

export function filterText(filter: V2Filter): string {
	const v = filter.value;
	const value = Array.isArray(v)
		? v.join(', ')
		: typeof v === 'string'
			? v
			: typeof v === 'number' || typeof v === 'boolean'
				? String(v)
				: v === undefined || v === null
					? ''
					: JSON.stringify(v);
	return `${fieldLabel(filter.field)} ${OP_LABEL[filter.op]()} ${value}`.trim();
}

/** A node of a path as the user reads it. */
export function nodeLabel(node: PathNode): string {
	if (node === null) return m.av2_path_end();
	return 'page' in node ? node.page : node.event;
}

/** A missing value of a dimension ("(none)"). */
export const NONE = () => m.av2_none();

/** What a missing value means for a dimension: no referrer is direct traffic. */
export const emptyValue = (dimension: string) =>
	dimension === 'referrer_source' || dimension === 'referrer_host' ? m.av2_direct() : NONE();
