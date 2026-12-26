// Apps from docker-compose (contract apps.md), simulated: the real catalogue of oxarium/apps, a
// check that reads the file and says what it makes and what stands in its way, an install whose
// services come up one after the other, and what the project knows of its app afterwards.
//
// Switches: sessionStorage['oxarium-mock-apps'] = '0' is a server without them;
// ['oxarium-mock-app-update'] = '1' makes every installed app of the catalogue one revision old;
// ['oxarium-mock-app-fails'] = '1' lets the next install fail (its last service does not come up);
// ['oxarium-mock-app-disks-lost'] = '1' loses the disks of every app, as when the installation came
// back on a new server and an app has no backup. The backups' own switches: ./app-backups.
import type { AppBackups, BackupSettings, RestoreStarted } from '#lib/features/apps/backups.js';
import type {
	App,
	AppCheck,
	AppDatabase,
	AppFinding,
	AppQuestion,
	AppSettings,
	AppSummary,
	ProjectApp
} from '#lib/features/apps/api.js';
import {
	backupsPage,
	backupView,
	BACKUP_MS,
	once,
	RESTORE_MS,
	save,
	savesOf,
	UNDO_MS,
	type MockSaves,
	type Restored
} from './app-backups';
import catalogue from './apps-catalog.json';
import { ComposeError, entry, pairs, placeholders, readYaml, scalar } from './compose-file';
import type { Entry } from './compose-file';
import { computeOf, deployApp, freeActiveLimit, type Hold } from './compute';
import {
	actorOf,
	audit,
	empty,
	fail,
	json,
	nameRules,
	now,
	Problem,
	projectById,
	requireAccount,
	requireRole,
	str,
	uniqueSlug,
	validate,
	workspaceById,
	type Ctx,
	type Handler
} from './context';
import { createDatabase, databaseView } from './databases';
import { randomToken, uuid, type MockDb, type MockProject } from './db';

type Settings = {
	name?: string;
	memory?: number;
	web?: { service: string; port: number }[];
	managed?: Record<string, string>;
	values?: Record<string, Value>;
	login?: { user?: string; password?: string; note?: string };
	translations?: AppSummary['translations'];
};
type Value = {
	generate?: string;
	value?: string;
	ask?: string;
	type?: AppQuestion['type'];
	choices?: string[];
	default?: string;
	optional?: boolean;
};

/** One entry of `catalog.json`, as `scripts/catalog.py` of oxarium/apps writes it. */
type Listed = {
	slug: string;
	revision: string;
	updated_at: string;
	settings: Settings & {
		name: string;
		description: string;
		category: AppSummary['category'];
		tags?: string[];
		website: string;
		docs?: string;
		source?: string;
		memory: number;
	};
	compose: string;
	logo: string;
	images: Record<string, { digest: string; bytes: number }>;
};
const LISTED = catalogue.apps as unknown as Listed[];

const LOGOS = import.meta.glob<string>('./app-logos/*', {
	eager: true,
	query: '?url',
	import: 'default'
});
const logo = (one: Listed) => LOGOS[one.logo.replace('logos/', './app-logos/')] ?? '';

/** What a project remembers of its app. */
export type MockApp = {
	slug: string | null;
	revision: string | null;
	installed_at: string;
	compose: string;
	settings: AppSettings | null;
	values: Record<string, string>;
	/** Where the database of each service is. It stays there, also when nobody chose it. */
	managed: Record<string, boolean>;
	volumes: ProjectApp['volumes'];
	databases: AppDatabase[];
	/** What it was before the update that is on its way: a canceled one leaves nothing behind. */
	before?: { deployment: string; state: Partial<MockApp> } | undefined;
	saves?: MockSaves;
};

const on = (key: string) =>
	typeof sessionStorage !== 'undefined' && sessionStorage.getItem(key) === '1';
/** A switch for one time: it is off again once it was used. */
const used = (key: string) => {
	if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(key);
};
export const appsOn = () =>
	typeof sessionStorage === 'undefined' || sessionStorage.getItem('oxarium-mock-apps') !== '0';

/** What the demo's servers have left for apps (MiB): enough for most, not for the largest. */
const FREE_MB = 1180;

// ------------------------------------------------------------------ the catalogue

const listed = (slug: string | undefined): Listed =>
	LISTED.find((one) => one.slug === slug) ?? fail(404, 'not_found');

const summary = (one: Listed): AppSummary => ({
	slug: one.slug,
	name: one.settings.name,
	description: one.settings.description,
	category: one.settings.category,
	tags: one.settings.tags ?? [],
	memory_mb: one.settings.memory,
	managed: Object.values(one.settings.managed ?? {}).length > 0 ? ['postgres'] : [],
	logo_url: logo(one),
	revision: one.revision,
	translations: one.settings.translations ?? {}
});

const downloadOf = (images: Listed['images'], used: string[]): number | null => {
	const sizes = [...new Set(used)].map((image) => images[image]?.bytes);
	return sizes.every((bytes) => bytes !== undefined)
		? sizes.reduce((sum, bytes) => sum + bytes, 0)
		: null;
};

/** `usual`: the default the compose file has for it; then `ask` is only what the form calls it. */
const question = (name: string, value: Value, usual: string | null): AppQuestion => ({
	name,
	label: value.ask ?? name,
	type: value.type ?? 'text',
	choices: value.choices ?? [],
	default: value.default ?? usual,
	optional: value.optional === true,
	generated: false
});

function detail(one: Listed): App {
	const usual = new Map(placeholders(one.compose).map((each) => [each.name, each.default]));
	return {
		...summary(one),
		website: one.settings.website,
		docs: one.settings.docs ?? null,
		source: one.settings.source ?? null,
		updated_at: one.updated_at,
		compose: one.compose,
		settings: one.settings,
		download_bytes: downloadOf(one.images, Object.keys(one.images)) ?? 0,
		questions: Object.entries(one.settings.values ?? {})
			.filter(([, value]) => value.ask)
			.map(([name, value]) => question(name, value, usual.get(name) ?? null))
	};
}

// ------------------------------------------------------------------ the check

type Source = {
	compose: string;
	settings: Settings;
	values: Record<string, string>;
	managed: Record<string, boolean>;
	images: Listed['images'];
	/** Somebody's own file: a plain Postgres in it is proposed as shared. */
	own: boolean;
};

const REFUSED: Record<string, AppFinding['code']> = {
	build: 'build_not_here',
	privileged: 'privileged',
	devices: 'not_allowed',
	gpus: 'not_allowed',
	pid: 'not_allowed',
	ipc: 'not_allowed',
	userns_mode: 'not_allowed',
	sysctls: 'not_allowed'
};
const IGNORED = ['ulimits', 'read_only', 'extra_hosts'];
/** Capabilities every app has anyway. */
const CAPABILITIES = new Set(['CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'SETGID', 'SETUID', 'KILL']);
const POSTGRES = /(^|\/)(postgres|pgvector\/pgvector)(:|@|$)/;

/** A question's kind from its name, for a file that does not say it. */
const SECRET = /PASS|SECRET|TOKEN|KEY|SALT/i;
/** Given by somebody else, so nothing that can be made up. */
const GIVEN = /SMTP|MAIL|API|S3|AWS|OAUTH|CLIENT|LICEN[CS]E|OPENAI|TELEGRAM|SLACK|GITHUB/i;
const kindOf = (name: string): AppQuestion['type'] =>
	SECRET.test(name)
		? 'secret'
		: /E?MAIL/i.test(name)
			? 'email'
			: /URL/i.test(name)
				? 'url'
				: 'text';

/** A mount whose content is needed: a file, a folder nobody writes to, or one of settings. */
const isFile = (from: string, to: string, mode: string): boolean =>
	/(^|,)ro(,|$)/.test(mode) || /\.\w+$/.test(from.replace(/^[./]+/, '')) || /\.d\/?$/.test(to);

function check(source: Source): AppCheck {
	const errors: AppFinding[] = [];
	const notes: AppFinding[] = [];
	const say = (
		list: AppFinding[],
		code: AppFinding['code'],
		service: string | null,
		at: { key: string; line: number } | null,
		message: string
	) =>
		list.push({
			service,
			key: at?.key ?? null,
			line: at?.line ?? null,
			column: null,
			code,
			message
		});

	const root = readYaml(source.compose);
	const holder = entry(root, 'services');
	if (holder?.value.kind !== 'map' || holder.value.entries.length === 0)
		throw new ComposeError(holder?.line ?? 1, 1, 'there is no service in "services"');

	const services: AppCheck['services'] = [];
	const databases: AppDatabase[] = [];
	const volumes = new Map<string, string[]>();
	const named = new Set(pairs(entry(root, 'volumes')?.value).map((one) => one.key));
	const published: AppCheck['web'] = [];
	const images: string[] = [];

	for (const { key: name, value: body } of holder.value.entries) {
		const get = (key: string): Entry | undefined => entry(body, key);
		const text = (key: string) => scalar(get(key)?.value);
		if (get('profiles')) {
			say(notes, 'not_started', name, get('profiles')!, 'has a profile');
			continue;
		}
		for (const [key, code] of Object.entries(REFUSED)) {
			const found = get(key);
			if (found && scalar(found.value) !== 'false')
				say(errors, code, name, found, `${key} is refused`);
		}
		for (const key of IGNORED) {
			const found = get(key);
			if (found) say(notes, 'not_followed', name, found, `${key} has no effect`);
		}
		const environmentFile = get('env_file');
		if (environmentFile) say(notes, 'env_file', name, environmentFile, 'the file is not here');
		const network = get('network_mode');
		if (network && scalar(network.value) !== 'bridge')
			say(errors, 'host_network', name, network, 'network_mode is refused');
		for (const { key: capability } of pairs(get('cap_add')?.value))
			if (!CAPABILITIES.has(capability.replace(/^CAP_/, '')))
				say(errors, 'capability', name, get('cap_add')!, `${capability} is refused`);

		const image = text('image');
		if (!image) {
			if (!get('build'))
				say(errors, 'image_missing', name, { key: 'image', line: body.line }, 'no image');
			continue;
		}
		const mounts = pairs(get('volumes')?.value);
		const environment = pairs(get('environment')?.value).map((one) => one.key);
		const wanted = source.settings.managed?.[name] !== undefined || source.own;
		if (POSTGRES.test(image) && wanted) {
			const manageable = environment.includes('POSTGRES_PASSWORD');
			const shared = manageable && source.managed[name] !== false;
			databases.push({
				service: name,
				type: 'postgres',
				shared,
				reason: shared ? null : manageable ? 'chosen' : 'not_manageable',
				bytes_used: null
			});
			if (shared) continue;
		}
		images.push(image);
		for (const mount of mounts) {
			const [from = '', to, mode = ''] = mount.key.split(':');
			const at = { key: 'volumes', line: mount.line };
			if (/docker\.sock/.test(mount.key)) say(errors, 'docker_socket', name, at, 'the socket');
			else if (/^\/etc\/(localtime|timezone)$/.test(from))
				say(notes, 'not_followed', name, at, `${from} is left out`);
			else if (to !== undefined && /^[/~]/.test(from))
				say(errors, 'host_path', name, at, `${from} is a folder of the server`);
			else if (to !== undefined && from.startsWith('.') && isFile(from, to, mode))
				say(errors, 'file_not_here', name, at, `${from} is only on your computer`);
			else {
				const folder = from.startsWith('.');
				if (folder) say(notes, 'folder_to_disk', name, at, `${from} becomes a disk`);
				else if (to !== undefined && !named.has(from) && !volumes.has(from))
					say(notes, 'disk_added', name, at, `${from} is not listed`);
				const disk =
					to === undefined
						? `${name}${from.replaceAll('/', '-')}`
						: folder
							? from.replace(/^[./]+/, '').replaceAll('/', '-') || name
							: from;
				volumes.set(disk, [...new Set([...(volumes.get(disk) ?? []), name])]);
			}
		}
		const ports = pairs(get('ports')?.value);
		for (const one of ports) {
			const port = Number(/(\d+)(?:\/\w+)?$/.exec(one.key.split('-').at(-1) ?? '')?.[1]);
			if (port) published.push({ service: name, port });
		}
		services.push({
			name: name.toLowerCase().replace(/[_.]/g, '-').slice(0, 20),
			compose_name: name,
			kind: 'worker',
			image,
			job: ['no', 'on-failure'].includes(text('restart').split(':')[0] ?? ''),
			waits_for: pairs(get('depends_on')?.value).map((one) => one.key)
		});
	}

	for (const [disk, users] of volumes)
		for (const name of users.slice(1)) {
			const at = pairs(entry(entry(holder.value, name)?.value, 'volumes')?.value);
			const mount = at.find((one) => one.key.startsWith(`${disk}:`));
			const line = mount?.line ?? 0;
			say(notes, 'shared_disk', name, { key: 'volumes', line }, `${disk} is shared`);
		}

	// The web address: as the settings say, else the one service that publishes a port.
	const candidates = published.filter(
		(one, i) => published.findIndex((other) => other.service === one.service) === i
	);
	const web = source.settings.web ?? (candidates.length === 1 ? candidates : []);
	// One service with several ports: the first is taken, and the others could be it as well.
	const choices = source.settings.web || published.length < 2 ? [] : published;
	if (web.length === 0 && choices.length > 0)
		say(errors, 'needs_answer', null, { key: 'web', line: 0 }, 'which service is the web page');
	for (const service of services) {
		const index = web.findIndex((one) => one.service === service.compose_name);
		if (index >= 0) service.kind = index === 0 ? 'web' : 'api';
	}
	if (web.length > 0)
		for (const one of published)
			if (!web.some((open) => open.service === one.service && open.port === one.port)) {
				const at = entry(entry(holder.value, one.service)?.value, 'ports');
				say(notes, 'port_not_opened', one.service, at ?? null, `${one.port} stays closed`);
			}

	// The names the file asks for: answered, filled by the settings, with a default, or a question.
	const questions: AppQuestion[] = [];
	const variables: AppCheck['variables'] = [];
	for (const { name, default: usual, must } of placeholders(source.compose)) {
		const rule = source.settings.values?.[name];
		const generated = must === null && SECRET.test(name) && !GIVEN.test(name);
		if (rule?.ask) questions.push(question(name, rule, usual));
		else if (!rule && usual !== null) variables.push({ name, default: usual });
		else if (!rule)
			questions.push({
				name,
				label: must || name,
				type: kindOf(name),
				choices: [],
				default: null,
				optional: must === null,
				generated
			});
	}
	const line = (name: string) =>
		source.compose.split('\n').findIndex((one) => one.includes(name)) + 1;
	for (const one of questions)
		if (!one.optional && one.default === null && !source.values[one.name])
			say(
				errors,
				'needs_answer',
				null,
				{ key: `values.${one.name}`, line: line(one.name) },
				'no value yet'
			);

	const memory = source.settings.memory ?? null;
	if (memory !== null && memory > FREE_MB)
		say(notes, 'too_much_memory', null, null, `${memory} MiB asked, ${FREE_MB} free`);
	return {
		services,
		volumes: [...volumes].map(([name, users]) => ({ name, services: users })),
		databases,
		web,
		web_choices: choices,
		questions,
		variables,
		notes,
		errors,
		memory_mb: memory,
		memory_free_mb: FREE_MB,
		download_bytes: downloadOf(source.images, images)
	};
}

/** The file of a request: an app of the catalogue, or somebody's own text. */
function sourceOf(ctx: Ctx): Source & { slug: string | null; revision: string | null } {
	const slug = str(ctx.body, 'slug');
	const compose = str(ctx.body, 'compose');
	validate([
		['compose', Boolean(slug) !== Boolean(compose), 'required'],
		['compose', compose.length <= 262_144, 'too_long']
	]);
	const values = (ctx.body.values ?? {}) as Record<string, string>;
	const managed = (ctx.body.managed ?? {}) as Record<string, boolean>;
	if (slug) {
		const one = listed(slug);
		const { settings, images } = one;
		return {
			slug,
			revision: one.revision,
			compose: one.compose,
			settings,
			values,
			managed,
			images,
			own: false
		};
	}
	const settings = (ctx.body.settings ?? {}) as Settings;
	const images = Object.assign({}, ...LISTED.map((one) => one.images)) as Listed['images'];
	return {
		slug: null,
		revision: null,
		compose,
		settings,
		values,
		managed,
		images,
		own: settings.managed === undefined
	};
}

function checked(source: Source): AppCheck {
	try {
		return check(source);
	} catch (error) {
		if (!(error instanceof ComposeError)) throw error;
		throw new Problem(422, 'compose_invalid', undefined, {
			findings: [
				{
					service: null,
					key: null,
					line: error.line,
					column: error.column,
					code: 'invalid',
					message: error.message
				}
			]
		});
	}
}

/** The check of an install or an update: what stands in the way ends it. */
function allowed(source: Source): AppCheck {
	const result = checked(source);
	if (result.errors.length > 0)
		throw new Problem(422, 'compose_not_supported', undefined, { findings: result.errors });
	return result;
}

// ------------------------------------------------------------------ an installed app

function appOf(db: MockDb, project: MockProject): MockApp {
	const app = db.apps?.[project.id] ?? fail(404, 'not_found');
	const { before } = app;
	const update = before
		? computeOf(db, project).deployments.find((one) => one.id === before.deployment)
		: undefined;
	if (!before || !update) return app;
	if (update.status === 'canceled' || update.status_message === 'backup_failed')
		Object.assign(app, before.state, { before: undefined });
	if (update.status === 'ready') {
		app.before = undefined;
		// The newest there is: nothing to update to until the switch is set again.
		if (app.slug) used('oxarium-mock-app-update');
	}
	return app;
}

/** The one Postgres of the workspace's apps. The first app that needs it brings it. */
const sharedPostgres = (db: MockDb, workspaceId: string) =>
	db.databases.find((one) => one.kind === 'apps' && one.workspace_id === workspaceId);

const services = (result: AppCheck) =>
	// What others wait for comes first, as the release does it.
	[...result.services]
		.sort((a, b) => a.waits_for.length - b.waits_for.length)
		.map((one) => ({
			name: one.name,
			kind: one.kind,
			image: one.image,
			job: one.job,
			disk: result.volumes.some((volume) => volume.services.includes(one.compose_name))
		}));

const disks = (result: AppCheck, old: MockApp['volumes'] = []): MockApp['volumes'] => [
	...result.volumes.map((one, i) => {
		const kept = old.find((volume) => volume.name === one.name);
		return {
			id: kept?.id ?? uuid(),
			name: one.name,
			service_names: one.services,
			bytes_used: kept?.bytes_used ?? (i + 1) * 23_068_672,
			in_use: true
		};
	}),
	// A disk the file no longer names stays until somebody deletes it.
	...old
		.filter((volume) => !result.volumes.some((one) => one.name === volume.name))
		.map((volume) => ({ ...volume, service_names: [], in_use: false }))
];

const places = (result: AppCheck): MockApp['managed'] =>
	Object.fromEntries(result.databases.map((one) => [one.service, one.shared]));

const databasesIn = (result: AppCheck): AppDatabase[] =>
	result.databases.map((one) => ({ ...one, bytes_used: one.shared ? 8_912_896 : null }));

/** `${NAME}` of the settings, from what was typed, generated or taken as a default. */
function filled(app: MockApp, settings: Settings, text: string | undefined): string | null {
	if (text === undefined) return null;
	const usual = new Map(placeholders(app.compose).map((one) => [one.name, one.default]));
	return text.replace(
		/\$\{([A-Za-z_]\w*)\}/g,
		(_, name: string) =>
			app.values[name] ?? settings.values?.[name]?.default ?? usual.get(name) ?? ''
	);
}

/** What the app is made of, as it stands. */
function itself(app: MockApp): { one: Listed | null; settings: Settings; result: AppCheck } {
	const one = app.slug ? listed(app.slug) : null;
	const settings = (one?.settings ?? app.settings ?? {}) as Settings;
	const result = checked({
		compose: app.compose,
		settings,
		values: app.values,
		managed: app.managed,
		images: {},
		own: one === null && settings.managed === undefined
	});
	return { one, settings, result };
}

const serving = (db: MockDb, project: MockProject): string | null =>
	computeOf(db, project).runtimes.find((one) => one.deployment_id)?.deployment_id ?? null;
const production = (db: MockDb, project: MockProject) =>
	db.environments.find((one) => one.project_id === project.id && one.kind === 'production')!;
const lost = (db: MockDb, project: MockProject): boolean =>
	computeOf(db, project).runtimes.some((one) => one.status_message === 'disk_lost');

/** The switch: every app stands still, its disks are on a server that is gone. Before each call. */
export function tickApps(db: MockDb): void {
	if (!on('oxarium-mock-app-disks-lost')) return;
	used('oxarium-mock-app-disks-lost');
	for (const project of db.projects)
		if (db.apps?.[project.id])
			for (const runtime of computeOf(db, project).runtimes)
				Object.assign(runtime, { status: 'stopped', status_message: 'disk_lost', instances: [] });
}

/** The app with other disks: they are filled first, while it goes on. */
function swapDisks(
	ctx: Ctx,
	project: MockProject,
	restore: Pick<Restored, 'backup_id' | 'undo' | 'disks' | 'databases' | 'takes'>
): RestoreStarted {
	const state = computeOf(ctx.db, project);
	if (state.deployments.some((one) => ['queued', 'planned', 'releasing'].includes(one.status)))
		fail(409, 'deployment_in_progress');
	const app = appOf(ctx.db, project);
	const saves = savesOf(app, serving(ctx.db, project));
	const gone = lost(ctx.db, project);
	const fails = once('oxarium-mock-app-restore-fails') ? 'no_backup' : null;
	const hold: Hold = {
		until: Date.now() + restore.takes,
		images: false,
		...(fails
			? { fails: { message: 'restore_failed', detail: `${fails}: there is no such backup` } }
			: {})
	};
	const { id } = deployApp(
		ctx.db,
		project,
		production(ctx.db, project),
		services(itself(app).result),
		actorOf(ctx.principal!),
		false,
		hold
	);
	const back = !restore.undo && !gone;
	saves.restore = { ...restore, deployment_id: id, at: Date.now(), fails, back };
	const kept = app.volumes
		.filter((disk) => disk.in_use && !restore.disks.includes(disk.name))
		.map((disk) => disk.name);
	const stay = app.databases
		.filter((one) => one.shared && !restore.databases.includes(one.service))
		.map((one) => one.service);
	return { deployment_id: id, kept_disks: kept, empty_disks: [], kept_databases: stay };
}

function view(ctx: Ctx, project: MockProject): ProjectApp {
	const app = appOf(ctx.db, project);
	const { one, settings, result } = itself(app);
	const state = computeOf(ctx.db, project);
	const old =
		one !== null && !app.before && on('oxarium-mock-app-update') && app.revision === one.revision;
	const login = settings.login;
	return {
		slug: app.slug,
		name: one?.settings.name ?? settings.name ?? project.name,
		revision: app.revision,
		update: old ? { revision: one.revision, updated_at: one.updated_at } : null,
		installed_at: app.installed_at,
		web: result.web.flatMap((port) => {
			const name = result.services.find((service) => service.compose_name === port.service)?.name;
			const runtime = state.runtimes.find((service) => service.service_name === name);
			return runtime
				? [
						{
							service_id: runtime.service_id,
							service_name: runtime.service_name,
							url: runtime.url
						}
					]
				: [];
		}),
		volumes: app.volumes,
		databases: app.databases,
		variables: result.variables.filter((variable) => app.values[variable.name] === undefined),
		notes: result.notes.filter((note) => note.code !== 'too_much_memory'),
		login:
			login && ctx.principal?.kind === 'account' && canDevelop(ctx, project)
				? {
						user: filled(app, settings, login.user),
						password: filled(app, settings, login.password),
						note: login.note ?? null
					}
				: null,
		translations: settings.translations ?? {}
	};
}

function canDevelop(ctx: Ctx, project: MockProject): boolean {
	try {
		requireRole(ctx, project.workspace_id, 'developer');
		return true;
	} catch {
		return false;
	}
}

/** What was typed, and one made up for what the settings generate or somebody left to us. */
const generated = (
	settings: Settings,
	questions: AppQuestion[],
	given: Record<string, string>
): Record<string, string> => {
	const out = { ...given };
	const made = [
		...Object.entries(settings.values ?? {}).flatMap(([name, one]) => (one.generate ? [name] : [])),
		...questions.flatMap((one) => (one.generated ? [one.name] : []))
	];
	for (const name of made) out[name] ||= randomToken(18);
	return out;
};

type Body = { project_id?: string };

const about = (project: MockProject) => ({ type: 'project', id: project.id, name: project.name });
const pageOf = (ctx: Ctx, project: MockProject): AppBackups =>
	backupsPage(
		ctx.db,
		appOf(ctx.db, project),
		computeOf(ctx.db, project).deployments,
		serving(ctx.db, project),
		lost(ctx.db, project)
	);

export const appRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/apps',
		(ctx) => {
			if (!ctx.principal) fail(401, 'unauthenticated');
			return json(200, { data: LISTED.map(summary) });
		}
	],
	[
		'GET',
		'/v1/apps/:app',
		(ctx) => {
			if (!ctx.principal) fail(401, 'unauthenticated');
			return json(200, detail(listed(ctx.params.app)));
		}
	],
	[
		'POST',
		'/v1/workspaces/:ws/apps/check',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws ?? '');
			requireRole(ctx, ws.id, 'developer');
			const source = sourceOf(ctx);
			const { project_id: projectId } = ctx.body as Body;
			// As an update: what the project has answered already is not asked again. It is a
			// variable of the project now, and changed there.
			const known = projectId ? appOf(ctx.db, projectById(ctx, projectId)).values : {};
			const result = checked({ ...source, values: { ...known, ...source.values } });
			const open = <T extends { name: string }>(list: T[]) =>
				list.filter((one) => !(one.name in known));
			return json(200, {
				...result,
				questions: open(result.questions),
				variables: open(result.variables)
			});
		}
	],
	[
		'POST',
		'/v1/workspaces/:ws/apps',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws ?? '');
			requireRole(ctx, ws.id, 'developer');
			const name = str(ctx.body, 'name');
			validate(nameRules('name', name, 64));
			const siblings = ctx.db.projects.filter((p) => p.workspace_id === ws.id);
			if (siblings.some((p) => p.name.toLowerCase() === name.trim().toLowerCase()))
				fail(409, 'name_taken');
			const source = sourceOf(ctx);
			const result = allowed(source);
			const one = source.slug ? listed(source.slug) : null;
			const project: MockProject = {
				id: uuid(),
				workspace_id: ws.id,
				name: name.trim(),
				slug: uniqueSlug(
					siblings.map((p) => p.slug),
					name
				),
				created_at: now(),
				updated_at: now(),
				app: {
					slug: source.slug,
					name: one?.settings.name ?? source.settings.name ?? name.trim(),
					logo_url: one ? logo(one) : null
				}
			};
			const env = {
				id: uuid(),
				project_id: project.id,
				name: 'production',
				kind: 'production' as const,
				created_at: now()
			};
			ctx.db.projects.push(project);
			ctx.db.environments.push(env);
			freeActiveLimit(ctx.db, project);
			const values = generated(source.settings, result.questions, source.values);
			(ctx.db.apps ??= {})[project.id] = {
				slug: source.slug,
				revision: source.revision,
				installed_at: now(),
				compose: source.compose,
				settings: source.slug ? null : source.settings,
				values,
				managed: places(result),
				volumes: disks(result),
				databases: databasesIn(result)
			};
			if (result.databases.some((one) => one.shared) && !sharedPostgres(ctx.db, ws.id))
				createDatabase(ctx.db, {
					kind: 'apps',
					workspace_id: ws.id,
					project_id: null,
					environment_id: null,
					catalog: 'starter',
					tier: 'paid'
				});
			const actor = actorOf(ctx.principal!);
			for (const [key, value] of Object.entries(values))
				ctx.db.variables.push({
					environment_id: env.id,
					key,
					value,
					managed: false,
					updated_at: now(),
					updated_by: actor
				});
			const fails = on('oxarium-mock-app-fails');
			if (fails) used('oxarium-mock-app-fails');
			const deployment = deployApp(ctx.db, project, env, services(result), actor, fails);
			audit(ctx, ws.id, 'project.created', about(project), { project_id: project.id });
			return json(201, { project, deployment_id: deployment.id });
		}
	],
	[
		'GET',
		'/v1/workspaces/:ws/apps/database',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws ?? '');
			const database = sharedPostgres(ctx.db, ws.id);
			if (!database) return fail(404, 'not_found');
			const apps = ctx.db.projects
				.filter((project) => project.workspace_id === ws.id)
				.flatMap((project) =>
					(ctx.db.apps?.[project.id]?.databases ?? [])
						.filter((one) => one.shared)
						.map((one) => ({
							project_id: project.id,
							project_name: project.name,
							service: one.service,
							bytes_used: one.bytes_used ?? null
						}))
				);
			return json(200, { database: databaseView(ctx.db, database), apps });
		}
	],
	[
		'GET',
		'/v1/projects/:project/app',
		(ctx) => json(200, view(ctx, projectById(ctx, ctx.params.project ?? '')))
	],
	[
		'GET',
		'/v1/projects/:project/app/source',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			requireRole(ctx, project.workspace_id, 'developer');
			requireAccount(ctx);
			const app = appOf(ctx.db, project);
			return json(200, { compose: app.compose, settings: app.settings });
		}
	],
	[
		'POST',
		'/v1/projects/:project/app/update',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			requireRole(ctx, project.workspace_id, 'developer');
			const app = appOf(ctx.db, project);
			const gone = lost(ctx.db, project);
			if (gone && ctx.body.empty_disks !== true) fail(409, 'disks_lost');
			const one = app.slug ? listed(app.slug) : null;
			const compose = one ? one.compose : str(ctx.body, 'compose') || app.compose;
			const settings = (one?.settings ?? ctx.body.settings ?? app.settings ?? {}) as Settings;
			const values = { ...app.values, ...((ctx.body.values ?? {}) as Record<string, string>) };
			const result = allowed({
				compose,
				settings,
				values,
				managed: app.managed,
				images: {},
				own: one === null && settings.managed === undefined
			});
			const state = {
				compose: app.compose,
				values: app.values,
				settings: app.settings,
				revision: app.revision,
				managed: app.managed,
				volumes: app.volumes,
				databases: app.databases
			};
			// Before anything is touched, the disks as they are.
			const saved =
				gone || ctx.body.without_backup === true
					? undefined
					: save(app, 'update', serving(ctx.db, project));
			Object.assign(app, {
				compose,
				values: generated(settings, result.questions, values),
				settings: one ? null : settings,
				revision: one ? one.revision : null,
				managed: { ...app.managed, ...places(result) },
				volumes: disks(result, app.volumes),
				databases: databasesIn(result)
			});
			const env = production(ctx.db, project);
			const actor = actorOf(ctx.principal!);
			const hold: Hold | undefined = saved && {
				until: Date.now() + BACKUP_MS,
				...(saved.fails
					? {
							fails: {
								message: 'backup_failed',
								detail: `${saved.fails}: the backup storage, packs/0193: timed out`
							}
						}
					: {})
			};
			const deployment = deployApp(ctx.db, project, env, services(result), actor, false, hold);
			app.before = { deployment: deployment.id, state };
			return json(201, { deployment_id: deployment.id });
		}
	],
	[
		'DELETE',
		'/v1/projects/:project/app/volumes/:volume',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			requireRole(ctx, project.workspace_id, 'admin');
			requireAccount(ctx);
			const app = appOf(ctx.db, project);
			const volume = app.volumes.find((one) => one.id === ctx.params.volume);
			if (!volume) return fail(404, 'not_found');
			if (str(ctx.body, 'confirm_name') !== volume.name) return fail(422, 'confirmation_mismatch');
			if (volume.in_use) return fail(409, 'volume_in_use');
			app.volumes = app.volumes.filter((one) => one !== volume);
			return empty();
		}
	],
	[
		'GET',
		'/v1/projects/:project/app/backups',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			return json(200, pageOf(ctx, project));
		}
	],
	[
		'POST',
		'/v1/projects/:project/app/backups',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			requireRole(ctx, project.workspace_id, 'admin');
			const { data, reason } = pageOf(ctx, project);
			if (data.some((one) => one.state === 'waiting' || one.state === 'running'))
				fail(409, 'backup_running');
			if (reason === 'no_storage') fail(501, 'not_supported');
			const app = appOf(ctx.db, project);
			const row = save(app, 'asked', serving(ctx.db, project)) ?? fail(409, 'conflict');
			audit(ctx, project.workspace_id, 'app.backup_requested', about(project), {
				project_id: project.id
			});
			return json(201, backupView(row));
		}
	],
	[
		'PATCH',
		'/v1/projects/:project/app/backups',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			requireRole(ctx, project.workspace_id, 'admin');
			const saves = savesOf(appOf(ctx.db, project), serving(ctx.db, project));
			const { stop_app, check, disks } = ctx.body as BackupSettings;
			if (stop_app !== undefined) saves.stop_app = stop_app;
			if (check !== undefined) saves.check = check;
			for (const disk of disks ?? []) {
				saves.off = saves.off.filter((id) => id !== disk.id);
				if (!disk.backed_up) saves.off.push(disk.id);
			}
			audit(ctx, project.workspace_id, 'app.backup_settings_changed', about(project), {
				project_id: project.id
			});
			return json(200, pageOf(ctx, project));
		}
	],
	[
		'POST',
		'/v1/projects/:project/app/restore',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			requireRole(ctx, project.workspace_id, 'admin');
			const id = str(ctx.body, 'backup_id');
			const { rows } = savesOf(appOf(ctx.db, project), serving(ctx.db, project));
			const row = rows.find((one) => one.id === id && backupView(one).state === 'done');
			if (!row)
				throw new Problem(422, 'validation_failed', [{ field: 'backup_id', code: 'not_found' }]);
			const started = swapDisks(ctx, project, {
				backup_id: row.id,
				undo: false,
				disks: row.disks.map((disk) => disk.name),
				databases: row.databases.map((one) => one.service),
				takes: RESTORE_MS
			});
			audit(ctx, project.workspace_id, 'app.restore_started', about(project), {
				project_id: project.id
			});
			return json(201, started);
		}
	],
	[
		'DELETE',
		'/v1/projects/:project/app/restore',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			requireRole(ctx, project.workspace_id, 'admin');
			const page = pageOf(ctx, project);
			if (!page.undo_until) fail(409, 'no_rollback_target');
			const started = swapDisks(ctx, project, {
				backup_id: null,
				undo: true,
				disks: page.restore?.disks ?? [],
				databases: page.restore?.databases ?? [],
				takes: UNDO_MS
			});
			audit(ctx, project.workspace_id, 'app.restore_undone', about(project), {
				project_id: project.id
			});
			return json(201, started);
		}
	]
];
