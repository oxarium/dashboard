// What the demo's builder reads from a repository beside its code (contract compute.md, "What a project
// needs beside its code"). The address decides, as in ./git:
// - `laravel` in its path: its key and its database are made for it, it works with Redis, and its
//   example lists a mail server;
// - `checkout`: its build names a variable that builds do not see;
// - `mailer`: it does not start without a key that nobody has set;
// - `kiosk`: it listens on port 3000, whatever it is given;
// - `sqlite`: it keeps its data in a file beside its code. Its first deployment makes a disk for it.
//   With `later` the file comes with the second one, so somebody is asked; with `inside` only the
//   code knows where the file is.
import type { Deployment } from '#lib/features/compute/api.js';
import { newestNeeds, type DeploymentNeeds } from '#lib/features/compute/needs.js';
import type { RepositoryLink } from '#lib/features/compute/deploys-api.js';
import { now } from './context';
import { createDatabase, newPassword, SYSTEM_ACTOR } from './databases';
import type { MockDb } from './db';

const NOTHING: DeploymentNeeds = {
	made: [],
	database: null,
	disks: [],
	addons: [],
	variables: [],
	address: [],
	build: []
};
/** The names that Laravel has for the parts of its database's address. */
const PARTS: [key: string, value: string][] = [
	['DB_CONNECTION', 'pgsql'],
	['DB_DATABASE', 'main'],
	['DB_HOST', 'db.oxarium.internal'],
	['DB_PASSWORD', ''],
	['DB_PORT', '5432'],
	['DB_USERNAME', 'app']
];

const environmentOf = (db: MockDb, item: Deployment) => ({
	has: (key: string) =>
		db.variables.find((one) => one.environment_id === item.environment_id && one.key === key),
	set: (key: string, value: string, managed: boolean) =>
		db.variables.push({
			environment_id: item.environment_id,
			key,
			value,
			managed,
			updated_at: now(),
			updated_by: managed ? SYSTEM_ACTOR : item.created_by
		})
});
const isNamed = (link: RepositoryLink, word: string) => link.repository.includes(word);

function ends(item: Deployment, message: Deployment['status_message'], detail: string): false {
	Object.assign(item, {
		status: 'failed',
		status_message: message,
		status_detail: detail,
		finished_at: now()
	});
	return false;
}

/** A service that has never run gets the disk by itself, and the variable that leads there. */
function sqlite(db: MockDb, link: RepositoryLink, item: Deployment): DeploymentNeeds {
	const { has, set } = environmentOf(db, item);
	const state = db.compute?.[item.project_id];
	const service = state?.services.find((one) => one.id === item.builds[0]?.service_id);
	if (!service || Object.keys(service.config?.disks ?? {}).length > 0) return NOTHING;
	const file = { service_name: service.name, made: false, only_read: false };
	if (isNamed(link, 'inside'))
		return { ...NOTHING, disks: [{ ...file, path: null, variables: {} }] };
	const place = { path: '/data', variables: { SQLITE_FILE: '/data/app.db' } };
	const runs = state?.runtimes.some(
		(one) =>
			one.environment_id === item.environment_id &&
			one.service_id === service.id &&
			one.deployment_id !== null
	);
	if (runs) return { ...NOTHING, disks: [{ ...file, ...place }] };
	if (isNamed(link, 'later')) return NOTHING;
	service.config = { ...service.config, disks: { data: place.path } };
	if (!has('SQLITE_FILE')) set('SQLITE_FILE', place.variables.SQLITE_FILE, false);
	return { ...NOTHING, made: ['SQLITE_FILE'], disks: [{ ...file, ...place, made: true }] };
}

/** The images are built, or the build failed for a variable (false: it ends there). */
export function builtWith(db: MockDb, link: RepositoryLink, item: Deployment): boolean {
	const { has, set } = environmentOf(db, item);
	item.needs = null;
	if (isNamed(link, 'checkout')) {
		const key = has('STRIPE_SECRET_KEY');
		if (key?.build) return true;
		if (key) item.needs = { ...NOTHING, build: ['STRIPE_SECRET_KEY'] };
		for (const entry of item.builds) entry.state = 'failed';
		return ends(
			item,
			'build_failed',
			'Error: STRIPE_SECRET_KEY is not set\n    at build/config.js:12'
		);
	}
	if (isNamed(link, 'sqlite')) {
		const needs = sqlite(db, link, item);
		item.needs = needs === NOTHING ? null : needs;
	}
	if (isNamed(link, 'mailer') && !has('RESEND_API_KEY'))
		item.needs = {
			...NOTHING,
			variables: [
				{ key: 'MAIL_FROM', example: 'hello@example.com' },
				{ key: 'RESEND_API_KEY', example: '' }
			]
		};
	if (!isNamed(link, 'laravel')) return true;

	for (const entry of item.builds) Object.assign(entry, { builder: 'php', framework: 'Laravel' });
	const made: string[] = [];
	const first = !has('DATABASE_URL');
	if (!has('APP_KEY')) {
		set('APP_KEY', `base64:${newPassword()}=`, false);
		made.push('APP_KEY');
	}
	if (first) {
		const project = db.projects.find((one) => one.id === item.project_id)!;
		createDatabase(db, {
			kind: 'project',
			workspace_id: project.workspace_id,
			project_id: project.id,
			environment_id: item.environment_id,
			catalog: 'starter'
		});
		for (const [key, value] of PARTS.filter(([key]) => !has(key))) {
			set(key, value || newPassword(), true);
			made.push(key);
		}
	}
	item.release_command = {
		command: 'php artisan migrate --force',
		service_name: item.builds[0]?.service_name ?? 'web',
		state: 'pending'
	};
	item.needs = {
		...NOTHING,
		made,
		database: first ? 'made' : 'there',
		addons: has('REDIS_HOST')
			? []
			: [
					{
						slug: 'redis',
						variables: { REDIS_HOST: 'host', REDIS_PASSWORD: 'password', REDIS_PORT: 'port' }
					}
				],
		variables: [
			{ key: 'MAIL_HOST', example: 'smtp.example.com' },
			{ key: 'MAIL_PASSWORD', example: '' },
			{ key: 'MAIL_USERNAME', example: '' }
		].filter(({ key }) => !has(key)),
		address: has('APP_URL') ? [] : ['APP_URL']
	};
	return true;
}

/** Its containers answer, or do not come up (false: it ends there). */
export function startedWith(db: MockDb, link: RepositoryLink, item: Deployment): boolean {
	if (item.release_command) item.release_command.state = 'succeeded';
	const service = db.compute?.[item.project_id]?.services.find(
		(one) => one.id === item.builds[0]?.service_id
	);
	if (isNamed(link, 'kiosk') && service?.config?.port !== 3000)
		return ends(
			item,
			'unhealthy',
			`service \`${service?.name ?? 'web'}\`: not ready within 60s: nothing listens on port 8080, but on 3000`
		);
	return isNamed(link, 'mailer') && !environmentOf(db, item).has('RESEND_API_KEY')
		? ends(item, 'unhealthy', 'web: Error: RESEND_API_KEY is required')
		: true;
}

/** What the project's code calls the parts of something that was added to it: each name with its part. */
export function namesFor(
	db: MockDb,
	addon: { project_id: string; environment_id: string; slug: string }
): Record<string, string> {
	const deployments = (db.compute?.[addon.project_id]?.deployments ?? []).filter(
		(one) => one.environment_id === addon.environment_id
	);
	const wanted = newestNeeds(deployments)?.addons.find((one) => one.slug === addon.slug);
	return wanted?.variables ?? {};
}
