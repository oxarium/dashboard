// Words for platform billing: plan names, prices, meters, quantities, invoice lines, limits.
import { bytes } from '#lib/features/fleet/units.js';
import { formatNumber, minorMoney, money, tag } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import type {
	Currency,
	MeterUsage,
	PlatformInvoiceLine,
	PlatformMeter,
	PlatformPlan,
	PlatformPlanName,
	TierLimits
} from './api';

const PLAN: Record<PlatformPlanName, () => string> = {
	free: m.platform_plan_free,
	pro: m.platform_plan_pro,
	team: m.platform_plan_team,
	enterprise: m.platform_plan_enterprise,
	self_host: m.platform_plan_self_host
};
export const planName = (plan: PlatformPlanName) => PLAN[plan]();

/**
 * "Rp 60.000 per month for the workspace", "$20 per month for the workspace", "Free", "By
 * contract": in the currency asked for, else the one the plan was read in, else IDR.
 */
export function priceText(
	plan: Pick<PlatformPlan, 'plan' | 'prices' | 'currency' | 'price_per'>,
	currency: Currency = plan.currency ?? 'IDR'
): string {
	if (plan.plan === 'enterprise') return m.platform_price_contract();
	if (plan.prices[currency] === 0) return m.platform_price_free();
	const price = minorMoney(plan.prices[currency], currency);
	return plan.price_per === 'project'
		? m.platform_price_per_project({ price })
		: m.platform_price_per_workspace({ price });
}

/** What a plan comes with, a line each, from what the plan itself says. */
export function planFacts(plan: Pick<PlatformPlan, 'tier' | 'fee_rate'>): string[] {
	return [
		plan.tier === 'paid' ? m.platform_tier_paid() : m.platform_tier_free(),
		...(plan.fee_rate > 0 ? [m.platform_fee_rate({ rate: formatNumber(plan.fee_rate * 100) })] : [])
	];
}

const METER: Record<PlatformMeter, [label: () => string, hint: () => string]> = {
	compute: [m.platform_meter_compute, m.platform_meter_compute_hint],
	database_compute: [m.platform_meter_database_compute, m.platform_meter_database_compute_hint],
	database_storage: [m.platform_meter_database_storage, m.platform_meter_database_storage_hint],
	egress: [m.platform_meter_egress, m.platform_meter_egress_hint],
	analytics_events: [m.platform_meter_analytics_events, m.platform_meter_analytics_events_hint],
	build_minutes: [m.platform_meter_build_minutes, m.platform_meter_build_minutes_hint],
	projects: [m.platform_meter_projects, m.platform_meter_projects_hint],
	payment_volume: [m.platform_meter_payment_volume, m.platform_meter_payment_volume_hint]
};
export const meterLabel = (meter: PlatformMeter) => METER[meter][0]();
export const meterHint = (meter: PlatformMeter) => METER[meter][1]();

const decimals = (value: number) =>
	new Intl.NumberFormat(tag(), { maximumFractionDigits: value < 10 ? 3 : 1 });

/** "12,5 GiB-hours", "1.204 events", "Rp1.250.000". */
export function quantityText(unit: MeterUsage['unit'], value: number): string {
	if (unit === 'idr') return money(value, 'IDR');
	const n =
		unit === 'events' || unit === 'minutes'
			? formatNumber(Math.round(value))
			: decimals(value).format(value);
	switch (unit) {
		case 'gib_hours':
			return m.platform_unit_gib_hours({ n });
		case 'gib_days':
			return m.platform_unit_gib_days({ n });
		case 'gib':
			return m.platform_unit_gib({ n });
		case 'project_days':
			return m.platform_unit_project_days({ n });
		case 'minutes':
			return m.platform_unit_minutes({ n });
		default:
			return m.platform_unit_events({ n });
	}
}

const UNIT_OF: Record<PlatformMeter, MeterUsage['unit']> = {
	compute: 'gib_hours',
	database_compute: 'gib_hours',
	database_storage: 'gib_days',
	egress: 'gib',
	analytics_events: 'events',
	build_minutes: 'minutes',
	projects: 'project_days',
	payment_volume: 'idr'
};

/** One invoice line in the reader's language (the server's description is English). */
export function lineText(line: PlatformInvoiceLine): string {
	// A monthly invoice counts the plan in days; a prepaid one (`amount`) says its own line.
	if (line.kind === 'plan' && line.plan && line.amount === undefined) {
		// The line does not carry the plan's price unit; the server's description names it.
		const per = line.description.includes('project-days');
		const n = decimals(line.quantity).format(line.quantity);
		return per
			? m.platform_line_plan_projects({ plan: planName(line.plan), n })
			: m.platform_line_plan_days({ plan: planName(line.plan), n });
	}
	if (line.kind === 'fee') {
		return m.platform_line_fee({
			rate: formatNumber(line.unit_price * 100),
			volume: money(line.quantity, 'IDR')
		});
	}
	if (line.meter) {
		return m.platform_line_usage({
			meter: meterLabel(line.meter),
			quantity: quantityText(UNIT_OF[line.meter], line.quantity),
			price: money(line.unit_price, 'IDR')
		});
	}
	return line.description;
}

const cpu = (millis: number) => m.platform_vcpu({ n: formatNumber(millis / 1000) });
const sleep = (seconds: number | null) =>
	seconds === null
		? m.platform_never_sleeps()
		: m.platform_sleeps_after({ minutes: formatNumber(Math.round(seconds / 60)) });

/** The tier's limits as two groups of rows. */
export function limitsRows(
	limits: TierLimits,
	/**
	 * The compute size the plan includes (`GET /v1/compute/sizes`), on cloud: a database runs on
	 * it, and so does a service when the size is `fixed`. The same source as the plan's card, so
	 * the two never disagree.
	 */
	size?: { cpu_millis: number; memory_bytes: number; fixed: boolean }
): { title: string; rows: { label: string; value: string }[] }[] {
	const db = size
		? { ...limits.database, cpu_millis: size.cpu_millis, memory_bytes: size.memory_bytes }
		: limits.database;
	const app = size?.fixed
		? { ...limits.compute, max_cpu_millis: size.cpu_millis, max_memory_bytes: size.memory_bytes }
		: limits.compute;
	return [
		{
			title: m.platform_limits_databases(),
			rows: [
				{ label: m.platform_limit_cpu(), value: cpu(db.cpu_millis) },
				{ label: m.platform_limit_memory(), value: bytes(db.memory_bytes) },
				{ label: m.platform_limit_storage(), value: bytes(db.quota_bytes) },
				{ label: m.platform_limit_sleep(), value: sleep(db.sleep_after_s) },
				{
					label: m.platform_limit_backups(),
					value: db.backup === 'pitr' ? m.platform_backup_pitr() : m.platform_backup_daily()
				}
			]
		},
		{
			title: m.platform_limits_services(),
			rows: [
				{ label: m.platform_limit_cpu_max(), value: cpu(app.max_cpu_millis) },
				{ label: m.platform_limit_memory_max(), value: bytes(app.max_memory_bytes) },
				{ label: m.platform_limit_replicas(), value: formatNumber(app.max_replicas) },
				{ label: m.platform_limit_sleep(), value: sleep(app.sleep_after_s) },
				{
					label: m.platform_limit_requests(),
					value:
						app.max_concurrent_requests === null
							? m.platform_no_limit()
							: formatNumber(app.max_concurrent_requests)
				}
			]
		}
	];
}
