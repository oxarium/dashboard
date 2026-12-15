// Admin console (`/v1/admin/*`, admin.md): every customer's workspaces, projects, accounts,
// money and compute. Operators only; anyone else gets 404.
import { draftApi, unwrap } from '#lib/api/client.js';
import { queryClient } from '#lib/api/query-client.js';
import type { components } from '#lib/api/schema-draft.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

type S = components['schemas'];
export type AdminProject = S['AdminProject'];
export type AdminProjectDetail = S['AdminProjectDetail'];
export type AdminAccount = S['AdminAccount'];
export type AdminAccountDetail = S['AdminAccountDetail'];
export type AdminCompute = S['AdminCompute'];
export type AdminWorkspace = S['AdminWorkspace'];
export type AdminWorkspaceDetail = S['AdminWorkspaceDetail'];
export type AdminWorkspaceStatus = S['AdminWorkspaceStatus'];
export type AdminPayment = S['AdminPlatformPayment'];
export type AdminPaymentDetail = S['AdminPlatformPaymentDetail'];
export type Currency = 'IDR' | 'USD';
export type AdminInvoice = S['AdminPlatformInvoice'];
export type PlatformInvoice = S['PlatformInvoice'];
export type PlatformPlan = S['PlatformPlan'];
export type PlatformPlanName = S['PlatformPlanName'];

export type ProjectFilters = { q?: string; suspended?: boolean };
export type AccountFilters = { q?: string; status?: 'active' | 'disabled'; operator?: boolean };
export type ComputeFilters = { q?: string; kind?: 'service' | 'database'; nodeId?: string };
export type WorkspaceFilters = {
	q?: string;
	plan?: PlatformPlanName;
	status?: AdminWorkspaceStatus;
	paid?: boolean;
	renewalDue?: boolean;
	credit?: boolean;
};
export type PaymentFilters = {
	status?: AdminPayment['status'];
	kind?: AdminPayment['kind'];
	/** The review queue: manual transfers with a proof, waiting for an operator. */
	review?: boolean;
};
export type InvoiceFilters = { q?: string };

export const adminKeys = {
	all: ['admin'] as const,
	projects: (f: ProjectFilters) => ['admin', 'projects', f] as const,
	project: (id: string) => ['admin', 'project', id] as const,
	accounts: (f: AccountFilters) => ['admin', 'accounts', f] as const,
	account: (id: string) => ['admin', 'account', id] as const,
	compute: (f: ComputeFilters) => ['admin', 'compute', f] as const,
	workspaces: (f: WorkspaceFilters) => ['admin', 'workspaces', f] as const,
	workspace: (id: string) => ['admin', 'workspace', id] as const,
	payments: (f: PaymentFilters) => ['admin', 'payments', f] as const,
	payment: (id: string) => ['admin', 'payment', id] as const,
	invoices: (f: InvoiceFilters) => ['admin', 'invoices', f] as const,
	plans: ['admin', 'plans'] as const
};

const PAGE = 50;
const page = <T extends { next_cursor: string | null }>(last: T) => last.next_cursor ?? undefined;

export const adminProjectsQuery = (f: ProjectFilters) =>
	infiniteQueryOptions({
		queryKey: adminKeys.projects(f),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/admin/projects', {
					params: {
						query: {
							limit: PAGE,
							...(f.q ? { q: f.q } : {}),
							...(f.suspended !== undefined ? { suspended: f.suspended } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: page
	});

export const adminProjectQuery = (id: string) =>
	queryOptions({
		queryKey: adminKeys.project(id),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/admin/projects/{project_id}', { params: { path: { project_id: id } } })
			)
	});

export const adminAccountsQuery = (f: AccountFilters) =>
	infiniteQueryOptions({
		queryKey: adminKeys.accounts(f),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/admin/accounts', {
					params: {
						query: {
							limit: PAGE,
							...(f.q ? { q: f.q } : {}),
							...(f.status ? { status: f.status } : {}),
							...(f.operator !== undefined ? { operator: f.operator } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: page
	});

export const adminAccountQuery = (id: string) =>
	queryOptions({
		queryKey: adminKeys.account(id),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/admin/accounts/{account_id}', { params: { path: { account_id: id } } })
			)
	});

export const adminComputeQuery = (f: ComputeFilters) =>
	infiniteQueryOptions({
		queryKey: adminKeys.compute(f),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/admin/compute', {
					params: {
						query: {
							limit: PAGE,
							...(f.q ? { q: f.q } : {}),
							...(f.kind ? { kind: f.kind } : {}),
							...(f.nodeId ? { node_id: f.nodeId } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: page
	});

export const adminWorkspacesQuery = (f: WorkspaceFilters) =>
	infiniteQueryOptions({
		queryKey: adminKeys.workspaces(f),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/admin/workspaces', {
					params: {
						query: {
							limit: PAGE,
							...(f.q ? { q: f.q } : {}),
							...(f.plan ? { plan: f.plan } : {}),
							...(f.status ? { status: f.status } : {}),
							...(f.paid ? { paid: true } : {}),
							...(f.renewalDue ? { renewal_due: true } : {}),
							...(f.credit ? { credit: true } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: page
	});

export const adminWorkspaceQuery = (id: string) =>
	queryOptions({
		queryKey: adminKeys.workspace(id),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/admin/workspaces/{workspace_id}', {
					params: { path: { workspace_id: id } }
				})
			)
	});

export const adminPaymentsQuery = (f: PaymentFilters) =>
	infiniteQueryOptions({
		queryKey: adminKeys.payments(f),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/admin/platform-payments', {
					params: {
						query: {
							limit: PAGE,
							...(f.status ? { status: f.status } : {}),
							...(f.kind ? { kind: f.kind } : {}),
							...(f.review ? { review: true } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: page
	});

export const adminPaymentQuery = (id: string) =>
	queryOptions({
		queryKey: adminKeys.payment(id),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/admin/platform-payments/{payment_id}', {
					params: { path: { payment_id: id } }
				})
			)
	});

/** Where the payment's newest transfer proof streams from (for `ProofPanel`'s `source`). */
export const paymentProofPath = (id: string) =>
	`/v1/admin/platform-payments/${encodeURIComponent(id)}/proof`;

export const adminInvoicesQuery = (f: InvoiceFilters) =>
	infiniteQueryOptions({
		queryKey: adminKeys.invoices(f),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/admin/platform-invoices', {
					params: {
						query: {
							limit: PAGE,
							...(f.q ? { q: f.q } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: page
	});

export const adminPlansQuery = () =>
	queryOptions({
		queryKey: adminKeys.plans,
		queryFn: () => unwrap(draftApi.GET('/v1/admin/plans'))
	});

/** After a change: the item's own page gets the answer, the lists load again. */
function changed<T extends { id: string }>(key: readonly unknown[], item: T): T {
	queryClient.setQueryData(key, (current: T | undefined) =>
		current ? { ...current, ...item } : current
	);
	void queryClient.invalidateQueries({ queryKey: adminKeys.all });
	return item;
}

export async function suspendProject(project: AdminProject, reason: string): Promise<AdminProject> {
	const done = await unwrap(
		draftApi.POST('/v1/admin/projects/{project_id}/suspend', {
			params: { path: { project_id: project.id } },
			body: { confirm_name: project.ref, reason }
		})
	);
	return changed(adminKeys.project(project.id), done);
}

export async function resumeProject(project: AdminProject, reason: string): Promise<AdminProject> {
	const done = await unwrap(
		draftApi.POST('/v1/admin/projects/{project_id}/resume', {
			params: { path: { project_id: project.id } },
			body: { reason }
		})
	);
	return changed(adminKeys.project(project.id), done);
}

export async function disableAccount(account: AdminAccount, reason: string): Promise<AdminAccount> {
	const done = await unwrap(
		draftApi.POST('/v1/admin/accounts/{account_id}/disable', {
			params: { path: { account_id: account.id } },
			body: { confirm_name: account.email, reason }
		})
	);
	return changed(adminKeys.account(account.id), done);
}

export async function enableAccount(account: AdminAccount, reason: string): Promise<AdminAccount> {
	const done = await unwrap(
		draftApi.POST('/v1/admin/accounts/{account_id}/enable', {
			params: { path: { account_id: account.id } },
			body: { reason }
		})
	);
	return changed(adminKeys.account(account.id), done);
}

export async function signOutAccount(account: AdminAccount): Promise<void> {
	await unwrap(
		draftApi.POST('/v1/admin/accounts/{account_id}/sign-out', {
			params: { path: { account_id: account.id } }
		})
	);
	void queryClient.invalidateQueries({ queryKey: adminKeys.account(account.id) });
}

/** Any plan, `enterprise` included; audited as `workspace.plan_changed`. */
export type SettablePlan = Exclude<PlatformPlanName, 'self_host'>;

export async function setWorkspacePlan(
	workspace: AdminWorkspace,
	plan: SettablePlan
): Promise<void> {
	await unwrap(
		draftApi.POST('/v1/admin/workspaces/{workspace_id}/plan', {
			params: { path: { workspace_id: workspace.id } },
			body: { plan }
		})
	);
	void queryClient.invalidateQueries({ queryKey: adminKeys.all });
}

/** An open invoice is voided with a reason; audited as `platform.invoice_voided`. */
export async function voidInvoice(invoice: PlatformInvoice, reason: string): Promise<void> {
	await unwrap(
		draftApi.POST('/v1/admin/platform-invoices/{invoice_id}/void', {
			params: { path: { invoice_id: invoice.id } },
			body: { reason }
		})
	);
	void queryClient.invalidateQueries({ queryKey: adminKeys.all });
}

/**
 * Approves a manual transfer that arrived, or rejects one that did not (a reason is
 * required to reject). Audited as `admin.platform_payment.approved|rejected`.
 */
export async function reviewPayment(
	payment: AdminPayment,
	decision: 'approve' | 'reject',
	reason?: string
): Promise<AdminPayment> {
	const done = await unwrap(
		draftApi.POST('/v1/admin/platform-payments/{payment_id}/review', {
			params: { path: { payment_id: payment.id } },
			body: { decision, ...(reason ? { reason } : {}) }
		})
	);
	return changed(adminKeys.payment(payment.id), done);
}

/** The currency a workspace is billed in from its next payment; open checkouts expire. */
export async function setWorkspaceCurrency(
	workspace: AdminWorkspace,
	currency: Currency
): Promise<void> {
	await unwrap(
		draftApi.POST('/v1/admin/workspaces/{workspace_id}/currency', {
			params: { path: { workspace_id: workspace.id } },
			body: { currency }
		})
	);
	void queryClient.invalidateQueries({ queryKey: adminKeys.all });
}

/** leaving.md: cancels a workspace's scheduled deletion, before `purge_at` (audited). */
export async function restoreAdminWorkspace(workspace: AdminWorkspace): Promise<void> {
	await unwrap(
		draftApi.POST('/v1/admin/workspaces/{workspace_id}/restore', {
			params: { path: { workspace_id: workspace.id } }
		})
	);
	void queryClient.invalidateQueries({ queryKey: adminKeys.all });
}
