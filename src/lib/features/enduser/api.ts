// Auth pillar: the people who sign in to the apps of a workspace (PRD: AU-01…AU-08, AT-01…AT-05).
// Not the dashboard's own accounts. Proposed API, not in the contract yet: see #lib/api/preview.
import { preview, type Page } from '#lib/api/preview.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

export type SignInMethod = 'google' | 'email_code' | 'password';
export const SIGN_IN_METHODS = ['google', 'email_code', 'password'] as const;

export type AuthSettings = {
	project_id: string;
	/** Hosted sign-in page of the workspace, with this project's branding. */
	login_url: string;
	methods: Record<SignInMethod, boolean>;
	branding: { app_name: string; accent: string; logo_url: string | null };
	oidc: { issuer: string; client_id: string; redirect_uris: string[] };
	users: { total: number; new_7d: number; active_7d: number; banned: number };
};

export type EndUserStatus = 'active' | 'banned';
export type EndUser = {
	id: string;
	email: string;
	name: string | null;
	status: EndUserStatus;
	methods: SignInMethod[];
	/** How many projects of the workspace this person has used (one identity for all). */
	projects: number;
	/** When they first opened this project (consent). */
	joined_at: string;
	last_seen_at: string | null;
};

export type AttributeType = 'string' | 'number' | 'boolean' | 'enum' | 'date' | 'json';
export const ATTRIBUTE_TYPES = ['string', 'number', 'boolean', 'enum', 'date', 'json'] as const;
/** `null` = no value. A JSON attribute holds any JSON; the others a scalar of their type. */
export type AttributeValue =
	string | number | boolean | null | AttributeValue[] | { [key: string]: AttributeValue };
/** Limits on a value; which ones apply depends on the type (AT-01). */
export type AttributeRules = {
	/** enum: the values to choose from. */
	options?: string[];
	/** number */
	min?: number;
	max?: number;
	/** string */
	max_length?: number;
	/** string: a regular expression the whole value must match. */
	pattern?: string;
};
export type Attribute = {
	id: string;
	name: string;
	type: AttributeType;
	scope: 'workspace' | 'project';
	writable_by: 'backend' | 'user';
	include_in_session: boolean;
	/** What a user has until a value is set. */
	default: AttributeValue;
	validation: AttributeRules;
	created_at: string;
};
export type NewAttribute = Pick<
	Attribute,
	'name' | 'type' | 'scope' | 'writable_by' | 'include_in_session' | 'default' | 'validation'
>;

/** `attribute` + `value`: only users whose attribute has exactly this value (AT-05). */
export type UserFilters = {
	search: string;
	status: EndUserStatus | '';
	attribute: string;
	value: string;
};

/** One person, with what the list leaves out (AU-06: the projects they use). */
export type EndUserDetail = EndUser & {
	used_projects: { id: string; name: string; joined_at: string; last_seen_at: string | null }[];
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
	attributes: (projectId: string) => ['project', projectId, 'auth', 'attributes'] as const
};

export const authSettingsQuery = (projectId: string) =>
	queryOptions({
		queryKey: authKeys.settings(projectId),
		queryFn: () => preview.get<AuthSettings>(`/v1/projects/${projectId}/auth`)
	});

export const usersQuery = (projectId: string, filters: UserFilters) =>
	infiniteQueryOptions({
		queryKey: authKeys.users(projectId, filters),
		queryFn: ({ pageParam }) =>
			preview.get<Page<EndUser>>(`/v1/projects/${projectId}/users`, {
				limit: 50,
				cursor: pageParam,
				search: filters.search,
				status: filters.status,
				// Half a filter filters nothing.
				...(filters.attribute && filters.value !== ''
					? { attribute: filters.attribute, value: filters.value }
					: {})
			}),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

export const userQuery = (projectId: string, userId: string) =>
	queryOptions({
		queryKey: authKeys.user(projectId, userId),
		queryFn: () => preview.get<EndUserDetail>(`/v1/projects/${projectId}/users/${userId}`)
	});

/** Sets (or with `null` clears) attribute values of one person. */
export function setUserAttributes(
	projectId: string,
	userId: string,
	values: Record<string, AttributeValue>
): Promise<EndUserDetail> {
	return preview.patch(`/v1/projects/${projectId}/users/${userId}/attributes`, values);
}

export const attributesQuery = (projectId: string) =>
	queryOptions({
		queryKey: authKeys.attributes(projectId),
		queryFn: async () =>
			(await preview.get<{ data: Attribute[] }>(`/v1/projects/${projectId}/attributes`)).data
	});

export function updateAuthSettings(
	projectId: string,
	change: {
		methods?: Partial<Record<SignInMethod, boolean>>;
		branding?: Partial<AuthSettings['branding']>;
		redirect_uris?: string[];
	}
): Promise<AuthSettings> {
	return preview.patch(`/v1/projects/${projectId}/auth`, change);
}

export function setUserBanned(userId: string, banned: boolean): Promise<EndUser> {
	return preview.post(`/v1/users/${userId}/${banned ? 'ban' : 'unban'}`);
}

/** Erases the person from the whole workspace (UU PDP). The API wants the email typed back. */
export function deleteUser(userId: string, confirmEmail: string): Promise<void> {
	return preview.delete(`/v1/users/${userId}`, { confirm_email: confirmEmail });
}

export function createAttribute(projectId: string, attribute: NewAttribute): Promise<Attribute> {
	return preview.post(`/v1/projects/${projectId}/attributes`, attribute);
}

export function deleteAttribute(attributeId: string): Promise<void> {
	return preview.delete(`/v1/attributes/${attributeId}`);
}

/** Same rule the API applies to attribute names. */
export const ATTRIBUTE_NAME = /^[a-z][a-z0-9_]{0,39}$/;
