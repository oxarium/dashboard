import { api, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { InvitationCreated, Member, Role } from '#lib/api/types.js';
import { queryOptions } from '@tanstack/svelte-query';

export const membersQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: keys.members(workspaceId),
		queryFn: async () =>
			(
				await unwrap(
					api.GET('/v1/workspaces/{workspace_id}/members', {
						params: { path: { workspace_id: workspaceId } }
					})
				)
			).data
	});

export const invitationsQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: keys.invitations(workspaceId),
		queryFn: async () =>
			(
				await unwrap(
					api.GET('/v1/workspaces/{workspace_id}/invitations', {
						params: { path: { workspace_id: workspaceId } }
					})
				)
			).data
	});

export function invite(workspaceId: string, email: string, role: Role): Promise<InvitationCreated> {
	return unwrap(
		api.POST('/v1/workspaces/{workspace_id}/invitations', {
			params: { path: { workspace_id: workspaceId } },
			body: { email, role }
		})
	);
}

export async function revokeInvitation(workspaceId: string, invitationId: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/workspaces/{workspace_id}/invitations/{invitation_id}', {
			params: { path: { workspace_id: workspaceId, invitation_id: invitationId } }
		})
	);
}

export function changeRole(workspaceId: string, accountId: string, role: Role): Promise<Member> {
	return unwrap(
		api.PATCH('/v1/workspaces/{workspace_id}/members/{account_id}', {
			params: { path: { workspace_id: workspaceId, account_id: accountId } },
			body: { role }
		})
	);
}

export async function removeMember(workspaceId: string, accountId: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/workspaces/{workspace_id}/members/{account_id}', {
			params: { path: { workspace_id: workspaceId, account_id: accountId } }
		})
	);
}
