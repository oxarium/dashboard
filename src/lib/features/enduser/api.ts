// Auth pillar: the people who sign in to the apps of a workspace (PRD: AU-01…AU-08, AT-01…AT-05).
// Not the dashboard's own accounts. Follows the contract's iteration-5 draft (`auth.md`,
// `openapi.yaml` tags enduser-auth, users, attributes): typed by `schema-draft.d.ts`.
import './errors.js';
import { draftApi, unwrap, unwrapApplied } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { queryOptions } from '@tanstack/svelte-query';

type Schemas = components['schemas'];

export type SignInMethod = Schemas['SignInMethod'];
/** `passkey` is missing from a server that does not serve passkeys yet. */
export const SIGN_IN_METHODS = ['google', 'email_code', 'password', 'passkey'] as const;

/** What one project adds to the workspace's sign-in: its look, the methods it turns off, its client. */
/** `api` is required by the contract, but the released server leaves it out (0.1.0-rc.2). */
export type ProjectAuth = Omit<Schemas['ProjectAuth'], 'api'> & {
	api?: Schemas['ProjectAuth']['api'];
};
export type ProjectAuthUpdate = Schemas['ProjectAuthUpdate'];
/** What the project's API host allows (supabase-js). */
export type ProjectApiAuth = Schemas['ProjectApiAuth'];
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
/** Why nobody can sign in now although the pages are ready, and since when (auth.md "Readiness"). */
export type SignInUnavailable = Schemas['SignInUnavailable'];
export type SignInUnavailableReason = Schemas['SignInUnavailableReason'];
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

export type AttributeType = Schemas['AttributeType'];
export const ATTRIBUTE_TYPES = ['string', 'number', 'boolean', 'enum', 'date', 'json'] as const;
/** `null` = no value. A JSON attribute holds any JSON; the others a scalar of their type. */
export type AttributeValue =
	string | number | boolean | null | AttributeValue[] | { [key: string]: AttributeValue };
/** Limits on a value; which ones apply depends on the type (AT-01). */
export type AttributeRules = Schemas['AttributeRules'];
export type Attribute = Omit<Schemas['Attribute'], 'default' | 'writers'> & {
	/** What a user has until a value is set. */
	default: AttributeValue;
	/**
	 * A shared attribute's projects that may write it (none: only people in the console); `null`
	 * for a project's own. Absent from an older control plane, which has no such list.
	 */
	writers?: string[] | null;
};
/** The scope decides where the definition is created (the workspace or the project). */
export type NewAttribute = Pick<
	Attribute,
	'name' | 'type' | 'scope' | 'writable_by' | 'include_in_session' | 'default' | 'validation'
> & { writers?: string[] };
/** The type and the scope of a definition never change. */
export type AttributeUpdate = Pick<
	Attribute,
	'writable_by' | 'include_in_session' | 'default' | 'validation'
> & { writers?: string[] };

export const authKeys = {
	all: (projectId: string) => ['project', projectId, 'auth'] as const,
	settings: (projectId: string) => ['project', projectId, 'auth', 'settings'] as const,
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
	unwrapApplied(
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
		// Getting ready takes seconds to minutes: look again until it is, or has failed. A database
		// that does not answer is back by itself or by somebody at the server.
		refetchInterval: (query) =>
			query.state.data?.state === 'preparing'
				? 3_000
				: query.state.data?.unavailable
					? 15_000
					: false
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

// Writing the workspace's document: `changeWorkspaceAuth` in ./providers, the only writer (it
// sends the whole document back, which the PUT needs).

/** A new secret key for the environment's backend, shown once; the old one works for 24 hours. */
export const rotateSecretKey = (environmentId: string) =>
	unwrap(
		draftApi.POST('/v1/environments/{environment_id}/auth/secret-key/rotate', {
			params: { path: { environment_id: environmentId } }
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

/** The workspace's own definitions: the shared attributes, the same in every project. */
export const workspaceAttributesQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: ['workspace', workspaceId, 'attributes'] as const,
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/workspaces/{workspace_id}/attributes', {
						params: { path: { workspace_id: workspaceId } }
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
