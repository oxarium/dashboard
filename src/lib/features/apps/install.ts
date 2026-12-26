// After an install or an update: what the rest of the console holds about the workspace's projects
// is asked again, and the project opens, where its App card shows the services coming up.
import { goto } from '$app/navigation';
import { keys } from '#lib/api/keys.js';
import { queryClient } from '#lib/api/query-client.js';
import type { Project, Workspace } from '#lib/api/types.js';
import { to } from '#lib/routes.js';
import type { AppInstalled } from './api';

export async function openInstalled(
	workspace: Pick<Workspace, 'id' | 'slug'>,
	installed: AppInstalled
): Promise<void> {
	const project: Project = installed.project;
	queryClient.setQueryData(keys.project(project.id), project);
	void queryClient.invalidateQueries({ queryKey: keys.projects(workspace.id) });
	void queryClient.invalidateQueries({ queryKey: keys.summary(workspace.id) });
	await goto(to.project(workspace.slug, project.id));
}

export async function openUpdated(
	workspace: Pick<Workspace, 'slug'>,
	projectId: string
): Promise<void> {
	// Everything of the project: its app, its summary, its services and deployments.
	await queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
	void queryClient.invalidateQueries({ queryKey: ['environment'] });
	await goto(to.project(workspace.slug, projectId));
}
