import { api, draftApi, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { ApiTokenCreated, CreateTokenRequest } from '#lib/api/types.js';
import { queryOptions } from '@tanstack/svelte-query';

export const tokensQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: keys.tokens(workspaceId),
		queryFn: async () =>
			(
				await unwrap(
					api.GET('/v1/workspaces/{workspace_id}/tokens', {
						params: { path: { workspace_id: workspaceId } }
					})
				)
			).data
	});

export function createToken(
	workspaceId: string,
	body: CreateTokenRequest
): Promise<ApiTokenCreated> {
	// The draft's: `sandboxes:run` is not in the released contract yet.
	return unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/tokens', {
			params: { path: { workspace_id: workspaceId } },
			body
		})
	) as Promise<ApiTokenCreated>;
}

export async function revokeToken(workspaceId: string, tokenId: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/workspaces/{workspace_id}/tokens/{token_id}', {
			params: { path: { workspace_id: workspaceId, token_id: tokenId } }
		})
	);
}
