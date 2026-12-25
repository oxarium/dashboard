import type { Page } from '@playwright/test';

/**
 * An agent's token asks for a change of a project's Data API, which then waits for an admin.
 * `project`: the project's path in the demo, signed in as its owner. Answers the status.
 */
export async function askDataApi(
	page: Page,
	project: string,
	change: Record<string, unknown>
): Promise<number> {
	return page.evaluate(
		async ({ projectId, change }) => {
			const send = (method: string, path: string, body?: unknown, token?: string) =>
				fetch(path, {
					method,
					credentials: 'include',
					headers: {
						...(body === undefined ? {} : { 'content-type': 'application/json' }),
						...(token ? { authorization: `Bearer ${token}` } : {}),
						'x-change-reason': 'The mobile app reads products without our server.'
					},
					body: body === undefined ? undefined : JSON.stringify(body)
				});
			const { data } = (await (await send('GET', '/v1/workspaces')).json()) as {
				data: { id: string; slug: string }[];
			};
			const acme = data.find((workspace) => workspace.slug === 'acme')!;
			const { token } = (await (
				await send('POST', `/v1/workspaces/${acme.id}/tokens`, {
					name: 'Claude Code',
					scopes: ['projects:read', 'databases:write']
				})
			).json()) as { token: string };
			return (await send('PATCH', `/v1/projects/${projectId}/data-api`, change, token)).status;
		},
		{ projectId: project.split('/').at(-1)!, change }
	);
}
