import type { components } from './schema';

type S = components['schemas'];

export type Problem = S['Problem'];
export type ProblemCode = Problem['code'];
export type Meta = S['Meta'];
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
export type Project = S['Project'];
export type ProjectPage = S['ProjectPage'];
export type Environment = S['Environment'];
export type EnvironmentKind = S['EnvironmentKind'];
export type Variable = S['Variable'];
export type TokenScope = S['TokenScope'];
export type ApiToken = S['ApiToken'];
export type ApiTokenCreated = S['ApiTokenCreated'];
export type CreateTokenRequest = S['CreateTokenRequest'];
export type Approval = S['Approval'];
export type ApprovalStatus = S['ApprovalStatus'];
export type ApprovalPage = S['ApprovalPage'];
export type AuditEvent = S['AuditEvent'];
export type AuditPage = S['AuditPage'];
export type Feature = Meta['features'][number];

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

export const TOKEN_SCOPES = [
	'projects:read',
	'projects:write',
	'variables:read',
	'variables:write',
	'approvals:read',
	'audit:read',
	'members:read'
] as const satisfies readonly TokenScope[];

const RANK: Record<Role, number> = { viewer: 0, developer: 1, admin: 2, owner: 3 };

/** True when `role` is at least `min` (owner > admin > developer > viewer). */
export function hasRole(role: Role | undefined, min: Role): boolean {
	return role !== undefined && RANK[role] >= RANK[min];
}
