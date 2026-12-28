// A project that runs a compose file of its repository (contract apps.md, "A compose file in a
// repository"), simulated: once the images are built the file is an app like every other, and what is
// missing in it ends the deployment. Which repositories have one: ./git.
import type { Deployment } from '#lib/features/compute/api.js';
import { savedFirst } from './app-disks';
import {
	bringPostgres,
	checked,
	databasesIn,
	disks,
	generated,
	places,
	repositorySource,
	services,
	type MockApp
} from './apps';
import { BUILT_AFTER, computeOf, fitApp, type MockCompute } from './compute';
import { now, Problem } from './context';
import type { MockDb, MockProject } from './db';
import { composeIn } from './git';

/** Why the file cannot run: what it wants to know, else the first thing that is in its way. */
function refusal(result: ReturnType<typeof checked>, file: string): string | null {
	const missing = result.errors.flatMap(({ key }) => /^values\.(.+)/.exec(key ?? '')?.[1] ?? []);
	if (missing.length > 0) return `\`${file}\` needs a value for ${missing.join(', ')}`;
	const [first] = result.errors;
	return first ? `\`${file}\`: Line ${first.line ?? 1}: ${first.message}` : null;
}

function fitIn(db: MockDb, project: MockProject, state: MockCompute, item: Deployment): void {
	const { file, repository } = state;
	const found = repository && composeIn(repository);
	const env = db.environments.find((one) => one.id === item.environment_id);
	if (!file || !found || !env) return;
	const ends = (detail: string) =>
		Object.assign(item, {
			status: 'failed',
			status_message: 'config_invalid',
			status_detail: detail,
			finished_at: now()
		});
	const source = repositorySource(found, file);
	let result: ReturnType<typeof checked>;
	try {
		result = checked(source);
	} catch (error) {
		if (!(error instanceof Problem)) throw error;
		ends(`\`${file.path}\`: ${error.message}`);
		return;
	}
	const why = refusal(result, file.path);
	if (why) {
		ends(why);
		return;
	}

	const old: MockApp | undefined = db.apps?.[project.id];
	const hold = old && !file.without_backup ? savedFirst(old, 'update', state) : undefined;
	const values = generated(file.settings, result.questions, file.values);
	for (const [key, value] of Object.entries(values))
		if (!db.variables.some((one) => one.environment_id === env.id && one.key === key))
			db.variables.push({
				environment_id: env.id,
				key,
				value,
				managed: false,
				updated_at: now(),
				updated_by: item.created_by
			});
	file.values = values;
	file.managed = { ...file.managed, ...places(result) };
	(db.apps ??= {})[project.id] = {
		...old,
		slug: null,
		revision: null,
		file: file.path,
		installed_at: old?.installed_at ?? now(),
		compose: found.compose,
		settings: file.settings,
		values,
		managed: file.managed,
		volumes: disks(result, old?.volumes),
		databases: databasesIn(result)
	};
	project.app = { slug: null, name: project.name, logo_url: null };
	bringPostgres(db, project.workspace_id, result);
	item.builds = fitApp(state, env, services(result)).builds;
	item.migrations = null;
	// From here on it waits for its images and starts them one after the other.
	(state.holds ??= {})[item.id] = hold ?? { until: Date.now() };
	item.status = hold ? 'planned' : 'releasing';
	const broken = result.release.find((one) => one.command.includes('exit 1'));
	if (broken) (state.breaks ??= {})[item.id] = `${broken.service}-release`;
}

/** The file of each build that has come to its end. Before each call, after ./compute's own. */
export function tickFiles(db: MockDb): void {
	for (const project of db.projects) {
		const state = db.compute?.[project.id];
		if (!state?.file) continue;
		for (const item of state.deployments) {
			if (!item.source.compose_file || item.builds.length > 0) continue;
			if (!['queued', 'building'].includes(item.status)) continue;
			if (Date.now() - Date.parse(item.started_at ?? item.created_at) < BUILT_AFTER) continue;
			fitIn(db, project, computeOf(db, project), item);
		}
	}
}
