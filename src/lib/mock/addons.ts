// What is added to a project from the catalogue, such as Redis or MySQL (contract addons.md),
// simulated. Inside it is an app (./apps): services, disks, deployments and backups of its own. What
// is here is where it belongs, what the project gets from it, and its end.
//
// Switches: sessionStorage['oxarium-mock-addons'] = '0' is a server without them. Those of ./apps and
// ./app-backups hold here too.
import type { Addon, AddonName, AddonVariable } from '#lib/features/addons/api.js';
import type { AppCheck } from '#lib/features/apps/api.js';
import type { Actor } from '#lib/api/types.js';
import {
	askForBackup,
	changeBackups,
	lostIn,
	restoreBackup,
	savedFirst,
	servingOf,
	showBackups,
	undoRestore,
	type Holder
} from './app-disks';
import {
	allowed,
	checked,
	disks,
	generated,
	LISTED,
	listed,
	logo,
	on,
	question,
	services,
	settled,
	used,
	type Listed,
	type MockApp
} from './apps';
import { placeholders } from './compose-file';
import { computeOf, deployApp, markConfigStale, type Hold, type MockCompute } from './compute';
import { namesFor } from './needs';
import {
	actorOf,
	audit,
	DAY,
	empty,
	environmentById,
	fail,
	json,
	now,
	projectById,
	requireAccount,
	requireRole,
	str,
	validate,
	type Ctx,
	type Handler
} from './context';
import { uuid, type MockDb, type MockEnvironment, type MockProject } from './db';

export type MockAddon = MockApp & {
	id: string;
	project_id: string;
	environment_id: string;
	slug: string;
	revision: string;
	name: string;
	/** What each variable of `gives` is called in this project. */
	keys: Record<string, string>;
	/** The project's own names for parts of its address, once somebody said them; else as its code reads them. */
	names?: Record<string, string>;
	previews: Addon['previews'];
	added_by: Actor;
	removed_at: string | null;
};

const LIMIT = 10;
const NAME = /^[a-z][a-z0-9-]{0,19}$/;
const KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const HIDDEN = '••••••••';

// ------------------------------------------------------------------ what it is

const inside = (db: MockDb, addon: MockAddon): MockProject => ({
	...db.projects.find((one) => one.id === addon.project_id)!,
	id: addon.id
});
const stateOf = (db: MockDb, addon: MockAddon): MockCompute => computeOf(db, inside(db, addon));
const environmentOf = (db: MockDb, addon: MockAddon): MockEnvironment =>
	db.environments.find((one) => one.id === addon.environment_id)!;

const source = (one: Listed, values: Record<string, string>) => ({
	compose: one.compose,
	settings: one.settings,
	values,
	managed: {},
	images: one.images,
	own: false
});

/** Where the project's services reach it: the first of its services is called as the add-on. */
function hostOf(name: string, result: AppCheck, service: string): string {
	const at = result.services.findIndex((one) => one.compose_name === service);
	return at > 0 ? `${name}-${result.services[at]?.name ?? service}` : name;
}

type Made = Pick<MockAddon, 'name' | 'keys' | 'values'>;

/** The variables that it gives; `open`: with the passwords in them. */
function given(one: Listed, made: Made, result: AppCheck, open: boolean) {
	const usual = new Map(placeholders(one.compose).map((each) => [each.name, each.default]));
	const filled = (template: string): string =>
		template.replace(/\$\{([^}]+)\}/g, (_, name: string) => {
			if (name === 'name') return made.name;
			if (name.startsWith('name.')) return hostOf(made.name, result, name.slice(5));
			const rule = one.settings.values?.[name];
			if (!open && (rule?.generate || rule?.type === 'secret')) return HIDDEN;
			return made.values[name] ?? rule?.default ?? usual.get(name) ?? '';
		});
	return Object.entries(one.settings.gives ?? {}).map(([name, template]) => ({
		name,
		key: made.keys[name] ?? name,
		text: filled(template)
	})) satisfies AddonVariable[];
}

/** A part of an address: the `port` of `redis://default:secret@redis:6379/0`. */
function partOf(address: string, part: string): string {
	if (part.startsWith('type:')) return part.slice(5);
	if (part.endsWith('url')) return address;
	const [, user, password, host, port, name] =
		/^\w+:\/\/(?:([^:@/]*)(?::([^@/]*))?@)?([^:/]+)(?::(\d+))?(?:\/([^?]*))?/.exec(address) ?? [];
	return { user, password, host, port, name }[part] ?? '';
}

/** And the names that the project has for its parts, as far as nothing else is called that. */
function namesOf(
	db: MockDb,
	addon: Pick<MockAddon, 'project_id' | 'environment_id' | 'slug' | 'names'> & { id?: string },
	gives: readonly AddonVariable[]
): AddonName[] {
	const address = gives.find((one) => one.text.includes('://'))?.text ?? '';
	const taken = new Set([
		...gives.map((one) => one.key),
		...db.variables
			.filter(
				(one) =>
					one.environment_id === addon.environment_id && !(addon.id && one.addon?.id === addon.id)
			)
			.map((one) => one.key)
	]);
	return Object.entries(addon.names ?? namesFor(db, addon))
		.filter(([key]) => !taken.has(key))
		.map(([key, part]) => ({ key, part, text: partOf(address, part) }));
}

// ------------------------------------------------------------------ names

/** What the services of an environment are called already. */
function namesIn(db: MockDb, project: MockProject, env: MockEnvironment): Set<string> {
	const states = (db.addons ?? [])
		.filter((one) => one.environment_id === env.id && !one.removed_at)
		.map((one) => stateOf(db, one));
	return new Set(
		[computeOf(db, project), ...states].flatMap((state) => state.services.map((one) => one.name))
	);
}

function freeName(base: string, taken: ReadonlySet<string>): string {
	if (!taken.has(base)) return base;
	for (let i = 2; ; i += 1) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/**
 * What its variables are called here: as somebody wishes, else as in the catalogue, else with its
 * own name in front. `but` is the add-on that is renamed, whose names are free.
 */
function keysFor(
	db: MockDb,
	env: MockEnvironment,
	one: Listed,
	name: string,
	wished: Record<string, string>,
	but?: MockAddon
): Record<string, string> {
	const taken = new Set(
		db.variables
			.filter((each) => each.environment_id === env.id && (!but || each.addon?.id !== but.id))
			.map((each) => each.key)
	);
	const keys: Record<string, string> = {};
	const rules: [string, boolean, string][] = [];
	for (const own of Object.keys(one.settings.gives ?? {})) {
		const wish = wished[own];
		if (wish !== undefined) {
			rules.push([`variables.${own}`, KEY.test(wish), wish ? 'invalid_format' : 'required']);
			rules.push([`variables.${own}`, !taken.has(wish), 'taken']);
		}
		const key =
			wish ?? (taken.has(own) ? `${name.toUpperCase().replaceAll('-', '_')}_${own}` : own);
		keys[own] = key;
		taken.add(key);
	}
	validate(rules);
	return keys;
}

// ------------------------------------------------------------------ its life

/** Starts it, once `hold` is over: a deployment of its own, beside those of the project's code. */
function start(db: MockDb, addon: MockAddon, actor: Actor, hold?: Hold, fails = false) {
	const one = listed(addon.slug);
	const result = checked(source(one, addon.values));
	const each = Math.max(16, Math.round((one.settings.memory * 2) / result.services.length));
	const deployment = deployApp(
		db,
		inside(db, addon),
		environmentOf(db, addon),
		services(result).map((service) => ({
			...service,
			name: hostOf(addon.name, result, service.compose_name),
			memory: each
		})),
		actor,
		fails,
		hold
	);
	const belongs = { id: addon.id, name: addon.name };
	Object.assign(deployment, { project_id: addon.project_id, addon: belongs });
	for (const runtime of stateOf(db, addon).runtimes) runtime.addon = belongs;
	return deployment;
}

/** Its variables, as the environment has them. The project's services get them at their next start. */
function handOver(db: MockDb, addon: MockAddon, actor: Actor): void {
	takeBack(db, addon);
	const one = listed(addon.slug);
	const result = checked(source(one, addon.values));
	const give = (key: string, value: string) =>
		db.variables.push({
			environment_id: addon.environment_id,
			key,
			value,
			managed: true,
			addon: { id: addon.id, name: addon.name },
			updated_at: now(),
			updated_by: actor
		});
	const gives = given(one, addon, result, true);
	for (const { key, text } of [...gives, ...namesOf(db, addon, gives)]) give(key, text);
	markConfigStale(db, addon.project_id, addon.environment_id);
}
function takeBack(db: MockDb, addon: MockAddon): void {
	db.variables = db.variables.filter((one) => one.addon?.id !== addon.id);
	markConfigStale(db, addon.project_id, addon.environment_id);
}

type Wanted = {
	one: Listed;
	name: string;
	keys: Record<string, string>;
	names?: Record<string, string>;
	values: Record<string, string>;
	previews: Addon['previews'];
};

function make(
	db: MockDb,
	project: MockProject,
	env: MockEnvironment,
	wanted: Wanted,
	actor: Actor,
	fails = false
): MockAddon {
	const { one } = wanted;
	const result = checked(source(one, wanted.values));
	const addon: MockAddon = {
		id: uuid(),
		project_id: project.id,
		environment_id: env.id,
		slug: one.slug,
		revision: one.revision,
		name: wanted.name,
		installed_at: now(),
		compose: one.compose,
		settings: null,
		values: generated(one.settings, result.questions, wanted.values),
		managed: {},
		volumes: disks(result),
		databases: [],
		keys: wanted.keys,
		names: wanted.names,
		previews: wanted.previews,
		added_by: actor,
		removed_at: null
	};
	(db.addons ??= []).push(addon);
	start(db, addon, actor, undefined, fails);
	handOver(db, addon, actor);
	return addon;
}

/** A new preview gets one of each that production has for it: empty, with passwords of its own. */
export function addToPreview(db: MockDb, project: MockProject, env: MockEnvironment): void {
	const production = db.environments.find(
		(one) => one.project_id === project.id && one.kind === 'production'
	);
	const all = (db.addons ?? []).filter(
		(one) => one.environment_id === production?.id && !one.removed_at && one.previews === 'own'
	);
	for (const addon of all) {
		const one = listed(addon.slug);
		// What was made up or typed as a secret stays in production.
		const values = Object.fromEntries(
			Object.entries(addon.values).filter(([name]) => {
				const rule = one.settings.values?.[name];
				return !rule?.generate && rule?.type !== 'secret';
			})
		);
		const { name, keys, previews } = addon;
		const names = addon.names ?? namesFor(db, addon);
		make(db, project, env, { one, name, keys, names, values, previews }, addon.added_by);
	}
}

/** They end with their environment, or with their project. */
export function dropAddons(db: MockDb, environmentIds: ReadonlySet<string>): void {
	for (const addon of db.addons ?? [])
		if (environmentIds.has(addon.environment_id) && db.compute) delete db.compute[addon.id];
	db.addons = db.addons?.filter((one) => !environmentIds.has(one.environment_id));
}

const purgeAt = (addon: MockAddon): string | null =>
	addon.removed_at && new Date(Date.parse(addon.removed_at) + DAY).toISOString();

/** A day after somebody removed one, its disks go and it is forgotten. */
export function tickAddons(db: MockDb): void {
	const gone = (one: MockAddon) => {
		const at = purgeAt(one);
		return at !== null && Date.parse(at) <= Date.now();
	};
	if (db.addons?.some(gone)) db.addons = db.addons.filter((one) => !gone(one));
}

// ------------------------------------------------------------------ the calls

/** What is asked for may be had: its name and the names of its variables. */
function wantedIn(ctx: Ctx, project: MockProject, env: MockEnvironment, taken: 409 | 422): Wanted {
	const one = LISTED.find((each) => each.slug === str(ctx.body, 'slug'));
	if (!one?.settings.gives)
		return fail(422, 'validation_failed', [{ field: 'slug', code: 'invalid_option' }]);
	const names = namesIn(ctx.db, project, env);
	const name = str(ctx.body, 'name') || freeName(one.slug, names);
	validate([['name', NAME.test(name), 'invalid_format']]);
	if (names.has(name)) {
		if (taken === 409) fail(409, 'name_taken');
		validate([['name', false, 'taken']]);
	}
	const wished = (ctx.body.variables ?? {}) as Record<string, string>;
	return {
		one,
		name,
		keys: keysFor(ctx.db, env, one, name, wished),
		values: (ctx.body.values ?? {}) as Record<string, string>,
		previews: ctx.body.previews === 'none' ? 'none' : 'own'
	};
}

/** The environment something is added to, for whoever may do so. */
function placeOf(ctx: Ctx) {
	const { env, project } = environmentById(ctx, ctx.params.environment ?? '');
	requireRole(ctx, project.workspace_id, env.kind === 'production' ? 'admin' : 'developer');
	if (project.app) fail(409, 'conflict');
	if (env.kind !== 'production') fail(409, 'not_in_preview');
	return { env, project };
}

type Found = { addon: MockAddon; env: MockEnvironment; project: MockProject; state: MockCompute };

/** One of them: to look at, to change (developer+, in production admin+) or for admins alone. */
function found(ctx: Ctx, to: 'see' | 'change' | 'administer'): Found {
	const addon = ctx.db.addons?.find((one) => one.id === ctx.params.addon);
	if (!addon) return fail(404, 'not_found');
	const project = projectById(ctx, addon.project_id);
	const env = environmentOf(ctx.db, addon);
	if (to !== 'see')
		requireRole(
			ctx,
			project.workspace_id,
			to === 'administer' || env.kind === 'production' ? 'admin' : 'developer'
		);
	const state = stateOf(ctx.db, addon);
	return { addon: settled(addon, state), env, project, state };
}
/** The same, unless it was removed. */
function present(ctx: Ctx, to: 'change' | 'administer'): Found {
	const one = found(ctx, to);
	if (one.addon.removed_at) fail(409, 'conflict');
	return one;
}

const note = (ctx: Ctx, { addon, project }: Pick<Found, 'addon' | 'project'>, action: string) =>
	audit(
		ctx,
		project.workspace_id,
		action,
		{ type: 'addon', id: addon.id, name: addon.name },
		{ project_id: project.id }
	);

function view(db: MockDb, held: MockAddon): Addon {
	const state = stateOf(db, held);
	const addon = settled(held, state);
	const one = listed(addon.slug);
	const result = checked(source(one, addon.values));
	const usual = new Map(placeholders(one.compose).map((each) => [each.name, each.default]));
	const serving = servingOf(state);
	const newest = state.deployments[0];
	const old = !addon.before && !addon.removed_at && on('oxarium-mock-app-update');
	const variables = given(one, addon, result, false);
	return {
		id: addon.id,
		project_id: addon.project_id,
		environment_id: addon.environment_id,
		slug: addon.slug,
		name: addon.name,
		title: one.settings.name,
		logo_url: logo(one),
		revision: addon.revision,
		update: old ? { revision: one.revision, updated_at: one.updated_at } : null,
		variables,
		names: addon.removed_at ? [] : namesOf(db, addon, variables),
		previews: addon.previews,
		questions: Object.entries(one.settings.values ?? {})
			.filter(([, value]) => value.ask)
			.map(([name, value]) => {
				const asked = question(name, value, usual.get(name) ?? null);
				const has = value.type === 'secret' ? null : (addon.values[name] ?? asked.default);
				return { ...asked, default: has };
			}),
		services: addon.removed_at
			? []
			: result.services.flatMap((service) => {
					const name = hostOf(addon.name, result, service.compose_name);
					const definition = state.services.find((each) => each.name === name);
					return definition
						? [
								{
									service_id: definition.id,
									service_name: name,
									compose_name: service.compose_name
								}
							]
						: [];
				}),
		volumes: addon.volumes.map((disk) => ({
			id: disk.id,
			name: disk.name,
			service_names: disk.service_names.map((service) => hostOf(addon.name, result, service)),
			bytes_used: disk.bytes_used
		})),
		memory_mb: one.settings.memory,
		deployment_id: serving,
		latest_deployment:
			newest && newest.id !== serving
				? {
						id: newest.id,
						number: newest.number,
						status: newest.status,
						status_message: newest.status_message,
						created_at: newest.created_at,
						git_sha: null,
						git_message: null
					}
				: null,
		added_at: addon.installed_at,
		added_by: addon.added_by,
		removed_at: addon.removed_at,
		purge_at: purgeAt(addon)
	};
}

function holder(ctx: Ctx, one: Found): Holder {
	return {
		app: one.addon,
		state: one.state,
		start: (hold) => start(ctx.db, one.addon, actorOf(ctx.principal!), hold),
		note: (action) => note(ctx, one, action)
	};
}

export const addonRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/environments/:environment/addons',
		(ctx) => {
			const { env } = environmentById(ctx, ctx.params.environment ?? '');
			const data = (ctx.db.addons ?? [])
				.filter((one) => one.environment_id === env.id)
				.map((one) => view(ctx.db, one))
				.sort((a, b) => a.name.localeCompare(b.name));
			return json(200, { data });
		}
	],
	[
		'POST',
		'/v1/environments/:environment/addons/check',
		(ctx) => {
			const { env, project } = placeOf(ctx);
			const wanted = wantedIn(ctx, project, env, 422);
			const result = checked(source(wanted.one, wanted.values));
			const gives = given(wanted.one, wanted, result, false);
			const place = { project_id: project.id, environment_id: env.id, slug: wanted.one.slug };
			const names = namesOf(ctx.db, { ...place, names: wanted.names }, gives);
			return json(200, { ...result, name: wanted.name, gives, names });
		}
	],
	[
		'POST',
		'/v1/environments/:environment/addons',
		(ctx) => {
			const { env, project } = placeOf(ctx);
			const there = (ctx.db.addons ?? []).filter(
				(one) => one.environment_id === env.id && !one.removed_at
			);
			if (there.length >= LIMIT) fail(409, 'addon_limit_reached');
			const wanted = wantedIn(ctx, project, env, 409);
			allowed(source(wanted.one, wanted.values));
			const fails = on('oxarium-mock-app-fails');
			if (fails) used('oxarium-mock-app-fails');
			const addon = make(ctx.db, project, env, wanted, actorOf(ctx.principal!), fails);
			note(ctx, { addon, project }, 'addon.added');
			return json(201, view(ctx.db, addon));
		}
	],
	['GET', '/v1/addons/:addon', (ctx) => json(200, view(ctx.db, found(ctx, 'see').addon))],
	[
		'PATCH',
		'/v1/addons/:addon',
		(ctx) => {
			const one = present(ctx, 'change');
			const { addon, env, state } = one;
			const entry = listed(addon.slug);
			const actor = actorOf(ctx.principal!);
			const values = (ctx.body.values ?? {}) as Record<string, string>;
			const wished = (ctx.body.variables ?? {}) as Record<string, string>;
			const names = ctx.body.names as Record<string, string> | undefined;
			if (Object.keys(values).length > 0) {
				if (state.deployments.some((each) => ['queued', 'releasing'].includes(each.status)))
					fail(409, 'deployment_in_progress');
				const asked = entry.settings.values ?? {};
				validate(
					Object.entries(values).map(([name, value]) => [
						`values.${name}`,
						!asked[name]?.choices || asked[name].choices.includes(value),
						'invalid_option'
					])
				);
				addon.values = { ...addon.values, ...values };
				start(ctx.db, addon, actor);
			}
			if (Object.keys(wished).length > 0)
				addon.keys = keysFor(ctx.db, env, entry, addon.name, { ...addon.keys, ...wished }, addon);
			if (names) addon.names = names;
			if (names || Object.keys(wished).length > 0) handOver(ctx.db, addon, actor);
			if (ctx.body.previews === 'own' || ctx.body.previews === 'none')
				addon.previews = ctx.body.previews;
			note(ctx, one, 'addon.changed');
			return json(200, view(ctx.db, addon));
		}
	],
	[
		'DELETE',
		'/v1/addons/:addon',
		(ctx) => {
			const one = present(ctx, 'administer');
			const { addon, state } = one;
			if (str(ctx.body, 'confirm_name') !== addon.name) fail(422, 'confirmation_mismatch');
			addon.removed_at = now();
			state.runtimes = [];
			for (const each of state.deployments)
				if (['queued', 'planned', 'releasing'].includes(each.status))
					Object.assign(each, { status: 'canceled', finished_at: now(), awaited_images: null });
			takeBack(ctx.db, addon);
			note(ctx, one, 'addon.removed');
			return empty();
		}
	],
	[
		'POST',
		'/v1/addons/:addon/recover',
		(ctx) => {
			const one = found(ctx, 'administer');
			const { addon, env, project } = one;
			if (!addon.removed_at) fail(409, 'conflict');
			const entry = listed(addon.slug);
			// A name that somebody took meanwhile becomes the first free one.
			const names = namesIn(ctx.db, project, env);
			const name = freeName(names.has(addon.name) ? addon.slug : addon.name, names);
			const taken = new Set(
				ctx.db.variables.filter((each) => each.environment_id === env.id).map((each) => each.key)
			);
			const kept = Object.fromEntries(
				Object.entries(addon.keys).filter(([, key]) => !taken.has(key))
			);
			if (name !== addon.name) one.state.services = [];
			addon.name = name;
			addon.keys = keysFor(ctx.db, env, entry, name, kept);
			addon.removed_at = null;
			start(ctx.db, addon, actorOf(ctx.principal!));
			handOver(ctx.db, addon, actorOf(ctx.principal!));
			note(ctx, one, 'addon.recovered');
			return json(201, view(ctx.db, addon));
		}
	],
	[
		'POST',
		'/v1/addons/:addon/update',
		(ctx) => {
			const one = present(ctx, 'change');
			const { addon, state } = one;
			const gone = lostIn(state);
			if (gone && ctx.body.empty_disks !== true) fail(409, 'disks_lost');
			const entry = listed(addon.slug);
			const result = allowed(source(entry, addon.values));
			const before = { compose: addon.compose, revision: addon.revision, volumes: addon.volumes };
			// Before anything is touched, the disks as they are.
			const hold =
				gone || ctx.body.without_backup === true || !servingOf(state)
					? undefined
					: savedFirst(addon, 'update', state);
			Object.assign(addon, {
				compose: entry.compose,
				revision: entry.revision,
				volumes: disks(result, addon.volumes)
			});
			const { id } = start(ctx.db, addon, actorOf(ctx.principal!), hold);
			addon.before = { deployment: id, state: before };
			note(ctx, one, 'addon.updated');
			return json(201, { deployment_id: id });
		}
	],
	[
		'POST',
		'/v1/addons/:addon/variables/reveal',
		(ctx) => {
			const one = present(ctx, 'administer');
			requireAccount(ctx);
			const entry = listed(one.addon.slug);
			const result = checked(source(entry, one.addon.values));
			note(ctx, one, 'addon.credentials_revealed');
			const gives = given(entry, one.addon, result, true);
			const names = namesOf(ctx.db, one.addon, gives).map((each) => ({ ...each, name: each.part }));
			return json(200, {
				data: [...gives, ...names].map(({ name, key, text }) => ({ name, key, value: text }))
			});
		}
	],
	['GET', '/v1/addons/:addon/backups', (ctx) => showBackups(ctx, holder(ctx, found(ctx, 'see')))],
	[
		'POST',
		'/v1/addons/:addon/backups',
		(ctx) => askForBackup(ctx, holder(ctx, present(ctx, 'administer')))
	],
	[
		'PATCH',
		'/v1/addons/:addon/backups',
		(ctx) => changeBackups(ctx, holder(ctx, present(ctx, 'administer')))
	],
	[
		'POST',
		'/v1/addons/:addon/restore',
		(ctx) => restoreBackup(ctx, holder(ctx, present(ctx, 'administer')))
	],
	[
		'DELETE',
		'/v1/addons/:addon/restore',
		(ctx) => undoRestore(ctx, holder(ctx, present(ctx, 'administer')))
	]
];
