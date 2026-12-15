// Platform billing (contract platform-billing.md, PRD WS-05): the plan Oxarium bills a
// workspace on, its metered usage per month and the platform's invoices. Typed by the draft.
import { draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { queryClient } from '#lib/api/query-client.js';
import { queryOptions } from '@tanstack/svelte-query';

type S = components['schemas'];
export type PlatformPlanName = S['PlatformPlanName'];
export type PlatformMeter = S['PlatformMeter'];
export type PlatformPlan = S['PlatformPlan'];
export type WorkspacePlan = S['WorkspacePlan'];
export type PlatformCheckout = S['PlatformCheckout'];
export type WorkspaceUsage = S['WorkspaceUsage'];
export type MeterUsage = WorkspaceUsage['meters'][number];
export type PlatformInvoice = S['PlatformInvoice'];
export type PlatformInvoiceLine = S['PlatformInvoiceLine'];
export type TierLimits = S['TierLimits'];

/** What an owner may choose; `enterprise` is set by the platform's operators. */
export const SELF_SERVE_PLANS = ['free', 'pro'] as const satisfies PlatformPlanName[];
/** A plan an owner may move to themselves (`team` is kept for workspaces already on it). */
export const isSelfServe = (plan: PlatformPlanName): plan is (typeof SELF_SERVE_PLANS)[number] =>
	(SELF_SERVE_PLANS as readonly PlatformPlanName[]).includes(plan);
const RANK: PlatformPlanName[] = ['free', 'pro', 'team', 'enterprise'];
export const isUpgrade = (from: PlatformPlanName, to: PlatformPlanName) =>
	RANK.indexOf(to) > RANK.indexOf(from);

export const platformKeys = {
	all: (workspaceId: string) => ['workspace', workspaceId, 'platform'] as const,
	plan: (workspaceId: string) => ['workspace', workspaceId, 'platform', 'plan'] as const,
	usage: (workspaceId: string, month: string) =>
		['workspace', workspaceId, 'platform', 'usage', month] as const,
	invoices: (workspaceId: string) => ['workspace', workspaceId, 'platform', 'invoices'] as const,
	plans: ['platform', 'plans'] as const,
	sizes: ['platform', 'compute-sizes'] as const
};

const wsPath = (workspaceId: string) => ({ params: { path: { workspace_id: workspaceId } } });

/** The plans a new workspace may start on; `enabled` is false where plans do not exist. */
export const plansQuery = () =>
	queryOptions({
		queryKey: platformKeys.plans,
		queryFn: () => unwrap(draftApi.GET('/v1/plans')),
		staleTime: 5 * 60_000
	});

/** The compute sizes by name, each with its label ("1 vCPU · 1 GB RAM"). */
export const computeSizesQuery = () =>
	queryOptions({
		queryKey: platformKeys.sizes,
		queryFn: () => unwrap(draftApi.GET('/v1/compute/sizes')),
		staleTime: 5 * 60_000
	});

/** The checkout of what a workspace owes now: the open one, or a new one when it expired. */
export function planCheckout(workspaceId: string): Promise<PlatformCheckout> {
	return unwrap(draftApi.POST('/v1/workspaces/{workspace_id}/plan/checkout', wsPath(workspaceId)));
}

export const planQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: platformKeys.plan(workspaceId),
		queryFn: () => unwrap(draftApi.GET('/v1/workspaces/{workspace_id}/plan', wsPath(workspaceId)))
	});

/** A month's usage (`YYYY-MM`, WIB); the current month is an estimate so far. */
export const usageQuery = (workspaceId: string, month: string) =>
	queryOptions({
		queryKey: platformKeys.usage(workspaceId, month),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/usage', {
					params: { path: { workspace_id: workspaceId }, query: { month } }
				})
			),
		staleTime: 60_000
	});

export const invoicesQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: platformKeys.invoices(workspaceId),
		queryFn: async () =>
			(await unwrap(draftApi.GET('/v1/workspaces/{workspace_id}/invoices', wsPath(workspaceId))))
				.data
	});

/** The owner changes the plan: an upgrade at once, a downgrade from next month. */
export async function changePlan(
	workspaceId: string,
	plan: (typeof SELF_SERVE_PLANS)[number]
): Promise<WorkspacePlan> {
	const updated = await unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/plan', { ...wsPath(workspaceId), body: { plan } })
	);
	queryClient.setQueryData(platformKeys.plan(workspaceId), updated);
	void queryClient.invalidateQueries({ queryKey: platformKeys.all(workspaceId) });
	return updated;
}

/** `YYYY-MM` of a date in WIB (UTC+7), the time zone platform billing counts in. */
export function wibMonth(at: Date = new Date()): string {
	const wib = new Date(at.getTime() + 7 * 3600_000);
	return `${wib.getUTCFullYear()}-${String(wib.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The current month and the `count - 1` before it, newest first. */
export function recentMonths(count: number, at: Date = new Date()): string[] {
	const [year, month] = wibMonth(at).split('-').map(Number);
	return Array.from({ length: count }, (_, back) => {
		const date = new Date(Date.UTC(year, month - 1 - back, 1));
		return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
	});
}
