import { formatNumber } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';

/** How long one request's statement may run, by whoever sends it. */
export const LIMITS = [
	{ field: 'anon_timeout_ms', label: m.data_api_limit_anon },
	{ field: 'user_timeout_ms', label: m.data_api_limit_user },
	{ field: 'server_timeout_ms', label: m.enduser_secret_key }
] as const;
export type LimitField = (typeof LIMITS)[number]['field'];

/** The most rows that one request may be set to give. */
export const MOST_ROWS = 10_000;

/** What the field for the rows holds; undefined unless it is a whole number from 1 to the most. */
export function limitRows(rows: string | number): number | undefined {
	const n = Number(rows);
	return Number.isInteger(n) && n >= 1 && n <= MOST_ROWS ? n : undefined;
}

/** 2500 → "2,5 s". */
export const limitText = (ms: number): string => `${formatNumber(ms / 1000)} s`;

/** What a field holds, in milliseconds; undefined unless it is between 1 and 60 seconds. */
export function limitMs(seconds: string | number): number | undefined {
	const ms = Math.round(Number(seconds) * 1000);
	return ms >= 1000 && ms <= 60_000 ? ms : undefined;
}
