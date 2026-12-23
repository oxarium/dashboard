// Auth pillar: the people who sign in to the apps of a workspace (PRD: AU-01…AU-08, AT-01…AT-05).
// Not the dashboard's own accounts. Follows the contract's iteration-5 draft (`auth.md`,
// `openapi.yaml` tags enduser-auth, users, attributes): typed by `schema-draft.d.ts`.
import './errors.js';
import { draftApi, unwrap, unwrapWithStatus } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

type Schemas = components['schemas'];

export type SignInMethod = Schemas['SignInMethod'];
export const SIGN_IN_METHODS = ['google', 'email_code', 'password'] as const;

/** What one project adds to the workspace's sign-in: its look, the methods it turns off, its client. */
export type ProjectAuth = Schemas['ProjectAuth'];
export type ProjectAuthUpdate = Schemas['ProjectAuthUpdate'];
export type AuthBranding = Schemas['AuthBranding'];
/** Sign-in belongs to the workspace: one identity for all of its projects. */
/** Whether the sign-in pages serve, and why not yet (auth.md "Readiness"). */
export type SignInState = 'preparing' | 'ready' | 'failed';
export type SignInStateReason =
	| 'creating_database'
	| 'unschedulable'
	| 'database_busy'
	| 'applying_schema'
	| 'database_failed'
	| 'schema_failed';
/**
 * `state` and `state_reason` are in the contract (openapi.yaml, WorkspaceAuth) but not yet in
 * the generated types here; a server from before them leaves both out.
 */
export type WorkspaceAuth = Schemas['WorkspaceAuth'] & {
	state?: SignInState | null;
	state_reason?: SignInStateReason | null;
};
export type WorkspaceAuthUpdate = Schemas['WorkspaceAuthUpdate'];
/** The SPF and DMARC records of the sender's domain, as DNS answers now (auth.md EM-02). */
export type SenderDns = Schemas['SenderDns'];
export type SenderDnsCheck = Schemas['SenderDnsCheck'];

export type EndUserStatus = Schemas['EndUserStatus'];
export type EndUser = Schemas['EndUser'];

export type AttributeType = Schemas['AttributeType'];
export const ATTRIBUTE_TYPES = ['string', 'number', 'boolean', 'enum', 'date', 'json'] as const;
/** `null` = no value. A JSON attribute holds any JSON; the others a scalar of their type. */
export type AttributeValue =
	string | number | boolean | null | AttributeValue[] | { [key: string]: AttributeValue };
/** Limits on a value; which ones apply depends on the type (AT-01). */
export type AttributeRules = Schemas['AttributeRules'];
export type Attribute = Omit<Schemas['Attribute'], 'default'> & {
	/** What a user has until a value is set. */
	default: AttributeValue;
};
/** The scope decides where the definition is created (the workspace or the project). */
export type NewAttribute = Pick<
	Attribute,
	'name' | 'type' | 'scope' | 'writable_by' | 'include_in_session' | 'default' | 'validation'
>;
/** The type and the scope of a definition never change. */
export type AttributeUpdate = Pick<
	Attribute,
	'writable_by' | 'include_in_session' | 'default' | 'validation'
>;

/**
 * `attribute` + `value`: only users whose attribute has exactly this value (AT-05). `state`: one
 * account state; `banned` is the contract's `status`, the others are a draft query (`state`).
 */
export type UserFilters = {
	search: string;
	state: 'confirmed' | 'unconfirmed' | 'anonymous' | 'banned' | '';
	attribute: string;
	value: string;
};

/** A page of accounts; `total` counts every account the filters match (draft). */
export type EndUserPage = Schemas['EndUserPage'] & { total?: number };

/** One person, with what the list leaves out (AU-06: the projects they use). */
export type EndUserDetail = Omit<Schemas['EndUserDetail'], 'attributes'> & {
	/** By attribute name; attributes without a stored value hold their default. */
	attributes: Record<string, AttributeValue>;
};

export const authKeys = {
	all: (projectId: string) => ['project', projectId, 'auth'] as const,
	settings: (projectId: string) => ['project', projectId, 'auth', 'settings'] as const,
	users: (projectId: string, filters: UserFilters) =>
		['project', projectId, 'auth', 'users', filters] as const,
	user: (projectId: string, userId: string) =>
		['project', projectId, 'auth', 'user', userId] as const,
	attributes: (projectId: string) => ['project', projectId, 'auth', 'attributes'] as const,
	workspace: (workspaceId: string) => ['workspace', workspaceId, 'auth'] as const,
	senderDns: (workspaceId: string, from: string | null) =>
		['workspace', workspaceId, 'auth-sender-dns', from] as const
};

// ---------------------------------------------------------------- settings

export const projectAuthQuery = (projectId: string) =>
	queryOptions({
		queryKey: authKeys.settings(projectId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/auth', {
					params: { path: { project_id: projectId } }
				})
			)
	});

export const updateProjectAuth = (
	projectId: string,
	change: ProjectAuthUpdate
): Promise<ProjectAuth> =>
	unwrap(
		draftApi.PATCH('/v1/projects/{project_id}/auth', {
			params: { path: { project_id: projectId } },
			body: change
		})
	);

export const workspaceAuthQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: authKeys.workspace(workspaceId),
		queryFn: (): Promise<WorkspaceAuth> =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/auth', {
					params: { path: { workspace_id: workspaceId } }
				})
			),
		// Getting ready takes seconds to minutes: look again until it is, or has failed.
		refetchInterval: (query) => (query.state.data?.state === 'preparing' ? 3_000 : false)
	});

/**
 * A live lookup with a small budget (10, then one per 6 s): asked when the settings open and on
 * "Check again", never again behind the person's back. `from` is the sender it was asked for:
 * another sender is another domain, so another answer.
 */
export const senderDnsQuery = (workspaceId: string, from: string | null) =>
	queryOptions({
		queryKey: authKeys.senderDns(workspaceId, from),
		queryFn: (): Promise<SenderDns> =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/auth/sender/dns', {
					params: { path: { workspace_id: workspaceId } }
				})
			),
		staleTime: Infinity,
		gcTime: 0,
		retry: false,
		refetchOnReconnect: false
	});

/** Secrets are write-only: leaving them out keeps the stored value. */
export const updateWorkspaceAuth = (
	workspaceId: string,
	change: WorkspaceAuthUpdate
): Promise<WorkspaceAuth> =>
	unwrap(
		draftApi.PUT('/v1/workspaces/{workspace_id}/auth', {
			params: { path: { workspace_id: workspaceId } },
			body: change
		})
	);

/** A new secret key for the environment's backend, shown once; the old one works for 24 hours. */
export const rotateSecretKey = (environmentId: string) =>
	unwrap(
		draftApi.POST('/v1/environments/{environment_id}/auth/secret-key/rotate', {
			params: { path: { environment_id: environmentId } }
		})
	);

// ---------------------------------------------------------------- users

export const usersQuery = (projectId: string, filters: UserFilters) =>
	infiniteQueryOptions({
		queryKey: authKeys.users(projectId, filters),
		queryFn: async ({ pageParam }): Promise<EndUserPage> => {
			const draft: object =
				filters.state && filters.state !== 'banned' ? { state: filters.state } : {};
			return unwrap(
				draftApi.GET('/v1/projects/{project_id}/users', {
					params: {
						path: { project_id: projectId },
						query: {
							limit: 50,
							...(pageParam ? { cursor: pageParam } : {}),
							...(filters.search ? { search: filters.search } : {}),
							...(filters.state === 'banned' ? { status: 'banned' as const } : {}),
							...draft,
							// Half a filter filters nothing.
							...(filters.attribute && filters.value !== ''
								? { attribute: filters.attribute, value: filters.value }
								: {})
						}
					}
				})
			);
		},
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

/** A person is addressed under their workspace; `projectId` adds that project's own attributes. */
type UserRef = { workspaceId: string; userId: string; projectId: string };
const userPath = (ref: UserRef) => ({ workspace_id: ref.workspaceId, user_id: ref.userId });

export const userQuery = (ref: UserRef) =>
	queryOptions({
		queryKey: authKeys.user(ref.projectId, ref.userId),
		queryFn: async () =>
			(await unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/users/{user_id}', {
					params: { path: userPath(ref), query: { project_id: ref.projectId } }
				})
			)) as EndUserDetail
	});

/** Sets (or with `null` clears) attribute values of one person. */
export async function setUserAttributes(
	ref: UserRef,
	values: Record<string, AttributeValue>
): Promise<EndUserDetail> {
	return (await unwrap(
		draftApi.PATCH('/v1/workspaces/{workspace_id}/users/{user_id}/attributes', {
			params: { path: userPath(ref), query: { project_id: ref.projectId } },
			body: values
		})
	)) as EndUserDetail;
}

type Ref = Pick<UserRef, 'workspaceId' | 'userId'>;

/**
 * Bans or lifts a ban. `held`: the API kept the request for an admin to approve (202; an API
 * token asked), so nothing changed yet.
 */
export async function setUserBanned(
	ref: Ref,
	change: { banned: true; reason: string } | { banned: false }
): Promise<{ held: boolean }> {
	const params = { path: userPath({ ...ref, projectId: '' }) };
	const { status } = await unwrapWithStatus(
		change.banned
			? draftApi.POST('/v1/workspaces/{workspace_id}/users/{user_id}/ban', {
					params,
					body: { reason: change.reason }
				})
			: draftApi.POST('/v1/workspaces/{workspace_id}/users/{user_id}/unban', { params })
	);
	return { held: status === 202 };
}

/** Signs the person out everywhere. */
export const revokeSessions = (ref: Ref): Promise<unknown> =>
	unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/users/{user_id}/sessions/revoke', {
			params: { path: userPath({ ...ref, projectId: '' }) }
		})
	);

/** Everything stored about the person, as one JSON document (UU PDP). */
export const exportUser = (ref: Ref): Promise<Record<string, unknown>> =>
	unwrap(
		draftApi.GET('/v1/workspaces/{workspace_id}/users/{user_id}/export', {
			params: { path: userPath({ ...ref, projectId: '' }) }
		})
	);

/** Erases the person from the whole workspace (UU PDP). The API wants the email typed back. */
export const deleteUser = (ref: Ref, confirmEmail: string): Promise<unknown> =>
	unwrap(
		draftApi.DELETE('/v1/workspaces/{workspace_id}/users/{user_id}', {
			params: { path: userPath({ ...ref, projectId: '' }) },
			body: { confirm_email: confirmEmail }
		})
	);

// ---------------------------------------------------------------- attributes

/** The definitions a project sees: its own and the workspace's. */
export const attributesQuery = (projectId: string) =>
	queryOptions({
		queryKey: authKeys.attributes(projectId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/projects/{project_id}/attributes', {
						params: { path: { project_id: projectId } }
					})
				)
			).data as Attribute[]
	});

export async function createAttribute(
	owner: { workspaceId: string; projectId: string },
	attribute: NewAttribute
): Promise<Attribute> {
	const { scope, ...body } = attribute;
	return (await unwrap(
		scope === 'workspace'
			? draftApi.POST('/v1/workspaces/{workspace_id}/attributes', {
					params: { path: { workspace_id: owner.workspaceId } },
					body
				})
			: draftApi.POST('/v1/projects/{project_id}/attributes', {
					params: { path: { project_id: owner.projectId } },
					body
				})
	)) as Attribute;
}

export async function updateAttribute(
	attributeId: string,
	change: Partial<AttributeUpdate>
): Promise<Attribute> {
	return (await unwrap(
		draftApi.PATCH('/v1/attributes/{attribute_id}', {
			params: { path: { attribute_id: attributeId } },
			body: change
		})
	)) as Attribute;
}

/** Deletes the definition and every value of it; the API wants the name typed back. */
export const deleteAttribute = (attributeId: string, confirmName: string): Promise<unknown> =>
	unwrap(
		draftApi.DELETE('/v1/attributes/{attribute_id}', {
			params: { path: { attribute_id: attributeId } },
			body: { confirm_name: confirmName }
		})
	);

/** Same rule the API applies to attribute names. */
export const ATTRIBUTE_NAME = /^[a-z][a-z0-9_]{0,39}$/;
