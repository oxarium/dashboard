import type { components } from './schema';
import type { components as DraftComponents } from './schema-draft';

type S = components['schemas'];

export type Problem = S['Problem'];
/** Released codes and those of the contract drafts the dashboard already has screens for. */
export type ProblemCode = Problem['code'] | DraftComponents['schemas']['Problem']['code'];
export type Meta = S['Meta'];
/** The contract's draft: why this server builds no repository. */
export type CannotBuild = NonNullable<DraftComponents['schemas']['Meta']['cannot_build']>;
/** The contract's draft: why this server has no sandboxes. */
export type CannotSandbox = NonNullable<DraftComponents['schemas']['Meta']['cannot_sandbox']>;
export type Role = S['Role'];
export type ActorType = S['ActorType'];
export type Actor = S['Actor'];
export type Account = S['Account'];
export type Workspace = S['Workspace'];
export type WorkspaceSummary = S['WorkspaceSummary'];
export type MeResponse = S['MeResponse'];
export type LoginResponse = S['LoginResponse'];
export type TotpEnrollment = S['TotpEnrollment'];
export type Session = S['Session'];
export type Member = S['Member'];
export type Invitation = S['Invitation'];
export type InvitationCreated = S['InvitationCreated'];
export type InvitationPreview = S['InvitationPreview'];
/** `app` is in the contract's draft: the app a project is, for its logo in lists. */
export type Project = S['Project'] & {
	app?: { slug: string | null; name: string; logo_url: string | null } | null;
};
export type ProjectPage = S['ProjectPage'];
/** The contract's draft: it counts the disks of the environment's services. */
export type ProjectSummary = DraftComponents['schemas']['ProjectSummary'];
export type Environment = S['Environment'];
export type EnvironmentKind = S['EnvironmentKind'];
/** Both are in the contract's draft: which add-on of the environment set it, and that builds see it. */
export type Variable = S['Variable'] & {
	addon?: { id: string; name: string } | null;
	build?: boolean;
};
/** `sandboxes:run` is in the contract's draft. */
export type TokenScope = S['TokenScope'] | 'sandboxes:run';
export type ApiToken = S['ApiToken'];
export type ApiTokenCreated = S['ApiTokenCreated'];
export type CreateTokenRequest = DraftComponents['schemas']['CreateTokenRequest'];
export type Approval = S['Approval'];
export type ApprovalStatus = S['ApprovalStatus'];
export type ApprovalPage = S['ApprovalPage'];
export type AuditEvent = S['AuditEvent'];
export type AuditPage = S['AuditPage'];
/**
 * Pillars the dashboard has screens for while the contract does not list them in `Meta.features`
 * yet. A server that does not send them gets the "not on this server" state, never made-up data.
 */
export type PlannedFeature = 'auth' | 'billing' | 'ledger' | 'analytics';
/** In the contract since OB-02 (a server from before it does not send it); newer than the generated types. */
export type AlertsFeature = 'alerts';
/**
 * insights.md "Web analytics v2": in the contract's draft, newer than the generated types.
 * `analytics_v2_embedded` comes with it on a server without oxa-analytics (the self-hosted
 * default): the overview without filters and realtime answer there, nothing else.
 */
export type AnalyticsV2Feature = 'analytics_v2' | 'analytics_v2_embedded';
/** The workspace's people, one row per person across its projects: no server lists it yet. */
export type PeopleFeature = 'people';
/**
 * One per group of calls that no released server answers yet (v0.1.0-rc.1 answers none of them):
 * `instance_backups` the installation's backup and recovery key
 * (`/v1/instance/backups…`), `auth_accounts` one project account's page and its actions
 * (`/v1/projects/{id}/users/{user_id}…`, adding a user), `auth_custom_domain` the workspace sign-in's
 * own domain (`custom_domain` in `PUT /v1/workspaces/{id}/auth`, which v0.1.0-rc.1 refuses as
 * `not_supported`), `instance_release` the newest release and its upgrade
 * (`/v1/instance/release…`). In the contract with `people`; a screen that needs them stays out of
 * sight without them.
 */
export type ProposedFeature =
	| 'instance_backups'
	| 'instance_release'
	| 'auth_accounts'
	| 'auth_custom_domain'
	// Apps from docker-compose (contract apps.md).
	| 'apps'
	// Redis, MySQL and others added to a project (contract addons.md).
	| 'addons'
	// Any repository by its address, built on the server (contract compute.md, "Any other Git").
	| 'git'
	// Containers for code that nobody has read yet (contract sandboxes.md).
	| 'sandboxes';
export type Feature =
	| Meta['features'][number]
	| PlannedFeature
	| AlertsFeature
	| AnalyticsV2Feature
	| PeopleFeature
	| ProposedFeature;

// Fleet (iteration 2, operators only). `Node` would clash with the DOM type, hence FleetNode.
export type Pool = S['Pool'];
export type NodeStatus = S['NodeStatus'];
export type NodeHealth = S['NodeHealth'];
export type Capacity = S['Capacity'];
export type Usage = S['Usage'];
export type FleetNode = S['Node'];
export type NodeDetail = S['NodeDetail'];
export type InstanceState = S['InstanceState'];
export type Instance = S['Instance'];
export type FleetOverview = S['FleetOverview'];
export type PoolSummary = FleetOverview['pools'][number];
export type JoinToken = S['JoinToken'];
export type JoinTokenCreated = S['JoinTokenCreated'];
export type ContainerSpec = S['ContainerSpec'];
export type SystemWorkload = S['SystemWorkload'];
export type SystemWorkloadDetail = S['SystemWorkloadDetail'];
export type UnschedulableReason = NonNullable<SystemWorkload['status']['unschedulable_reason']>;
export type CreateSystemWorkloadRequest = S['CreateSystemWorkloadRequest'];
export type UpdateSystemWorkloadRequest = S['UpdateSystemWorkloadRequest'];
export type Operation = S['Operation'];
export type Operator = S['Operator'];

// Databases (iteration 3, see contract/database.md).
export type DatabaseKind = S['DatabaseKind'];
export type DatabaseTier = S['DatabaseTier'];
export type DatabaseStatus = S['DatabaseStatus'];
export type DatabaseStatusMessage = NonNullable<S['Database']['status_message']>;
export type DbRole = S['DbRole'];
export type ExtensionName = S['ExtensionName'];
type DraftDatabase = DraftComponents['schemas']['Database'];
/**
 * Backup retention and storage (#33), the source of a restore into a new database (#30) and the
 * maintenance window with planned work (#35) and backups `off` on a server without storage are on
 * contract main and in the draft types; the released schema does not have them yet.
 */
type DraftDatabaseFields = Pick<
	DraftDatabase,
	'restored_from' | 'maintenance_window' | 'maintenance'
>;
export type Database = Omit<S['Database'], 'backup' | 'connection'> & {
	backup: Omit<S['Database']['backup'], 'mode'> &
		Pick<
			DraftDatabase['backup'],
			'mode' | 'retention_failed_at' | 'retention_error' | 'storage_bytes'
		>;
	connection: S['Database']['connection'] & Pick<DraftDatabase['connection'], 'user_projects'>;
} & DraftDatabaseFields;
export type RevealCredentialsRequest = DraftComponents['schemas']['RevealCredentialsRequest'];
export type RevealedCredentials = DraftComponents['schemas']['RevealedCredentials'];
export type MaintenanceWindow = DraftComponents['schemas']['MaintenanceWindow'];
export type Weekday = NonNullable<MaintenanceWindow['weekday']>;
export type ScheduledMaintenance = DraftComponents['schemas']['ScheduledMaintenance'];
export type DatabaseAnnotation = DraftComponents['schemas']['DatabaseAnnotation'];
export type AnnotationKind = DatabaseAnnotation['kind'];
export type MetricsRange = DraftComponents['schemas']['MetricsRange'];
export type DatabaseMetrics = DraftComponents['schemas']['DatabaseMetrics'];
export type DatabaseList = S['DatabaseList'];
export type Backup = S['Backup'];
export type BackupList = Omit<S['BackupList'], 'mode'> &
	Pick<DraftComponents['schemas']['BackupList'], 'mode'>;
export type RestoreRequest = S['RestoreRequest'];
export type RestoreTarget = RestoreRequest['target'];
export type Extension = S['Extension'];
export type DatabaseSchema = S['DatabaseSchema'];
export type SchemaInfo = DatabaseSchema['schemas'][number];
export type TableInfo = SchemaInfo['tables'][number];
export type ColumnInfo = TableInfo['columns'][number];
export type QueryRequest = S['QueryRequest'];
export type QueryResult = S['QueryResult'];
export type QueryValue = QueryResult['rows'][number][number];
export type DbSession = S['DbSession'];
export type DbSessionCreated = S['DbSessionCreated'];
export type WorkspaceDatabaseGrant = S['WorkspaceDatabaseGrant'];
export type GrantPrivilege = WorkspaceDatabaseGrant['privileges'][number];
export type WorkspaceDatabaseAccess = S['WorkspaceDatabaseAccess'];
export type AdminDatabase = S['AdminDatabase'] & DraftDatabaseFields;
export type AdminDatabasePage = S['AdminDatabasePage'];
export type AdminUpdateDatabaseRequest = S['AdminUpdateDatabaseRequest'];
export type MoveDatabaseRequest = S['MoveDatabaseRequest'];
export type ApprovalAction = Approval['action'];

export const POOLS = [
	'system',
	'edge',
	'compute',
	'db-free',
	'db-paid',
	'builder'
] as const satisfies readonly Pool[];

export const NODE_HEALTH = [
	'healthy',
	'suspect',
	'down',
	'unknown'
] as const satisfies readonly NodeHealth[];

export const ROLES = ['owner', 'admin', 'developer', 'viewer'] as const satisfies readonly Role[];

/** Every scope there is, in the order the form shows them: what an app needs first. */
export const TOKEN_SCOPES = [
	'projects:read',
	'projects:write',
	'deployments:read',
	'deployments:write',
	'sandboxes:run',
	'logs:read',
	'variables:read',
	'variables:write',
	'databases:read',
	'databases:write',
	'auth:read',
	'auth:write',
	'billing:read',
	'billing:write',
	'metrics:read',
	'members:read',
	'approvals:read',
	'audit:read'
] as const satisfies readonly TokenScope[];

const RANK: Record<Role, number> = { viewer: 0, developer: 1, admin: 2, owner: 3 };

/** True when `role` is at least `min` (owner > admin > developer > viewer). */
export function hasRole(role: Role | undefined, min: Role): boolean {
	return role !== undefined && RANK[role] >= RANK[min];
}
