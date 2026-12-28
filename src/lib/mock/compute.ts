// Mock of the compute pillar, following the contract's iteration-4 draft (`compute.md`):
// services and what each environment runs of them, deployments with builds and a migration plan,
// domains, cron runs and logs. Development only. Time moves things along (`tickCompute`): a
// deployment builds, releases and becomes ready while you watch.
import type { Actor } from '#lib/api/types.js';
import type {
	CronRun,
	Deployment,
	DeploymentBuild,
	DeploymentStatus,
	Domain,
	LogLine,
	LogStream,
	ServiceKind,
	ServiceRuntime
} from '#lib/features/compute/api.js';
import type {
	DeploySettings,
	GithubInstallation,
	GithubRepository,
	RegistryCredential,
	RepositoryLink
} from '#lib/features/compute/deploys-api.js';
import {
	actorOf,
	audit,
	empty,
	environmentById,
	fail,
	json,
	noRoom,
	now,
	paginate,
	Problem,
	projectById,
	requireAccount,
	requireOperator,
	requireRole,
	str,
	validate,
	workspaceById,
	type Ctx,
	type Handler
} from './context';
import { uuid, type MockDb, type MockEnvironment, type MockProject } from './db';
import type { Saving } from './app-backups';
import { chooseSize, isCloud, withSize } from './cloud';
import { diskRules, disksLostIn, disksView, emptyDisks, mountDisks, type MockDisk } from './disks';
import { fitsOn, freeMemoryOn } from './fleet';
import {
	composeIn,
	FETCHED_AFTER,
	fetched,
	FINGERPRINT,
	linkByAddress,
	offered,
	publicKey
} from './git';
import { builtWith, startedWith } from './needs';
import { planNameOf } from './platform';
import { endSandboxes } from './sandboxes';
import { projectRef, random } from './ref';
import { hosts } from './hosts';
import { SHOP_MEMORY_MIB, shop } from './sample';

const SEC = 1_000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const MIB = 1024 * 1024;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

type Definition = {
	id: string;
	name: string;
	kind: ServiceKind;
	builder: string;
	static: boolean;
	/** Set when the definition was made or changed through the API; the seed leaves them out. */
	root?: string;
	config?: Record<string, unknown>;
	created_at?: string;
	updated_at?: string;
};

export type MockCompute = {
	/** Immutable project ref: names hostnames and registry repositories. */
	ref: string;
	services: Definition[];
	runtimes: ServiceRuntime[];
	deployments: Deployment[];
	domains: Domain[];
	/** Cron runs by `<environment>/<service>`, newest first. */
	runs: Record<string, CronRun[]>;
	/** Unset until changed: the defaults apply. */
	deploySettings?: Omit<DeploySettings, 'preview_limit'>;
	repository?: RepositoryLink;
	/** Pull sign-ins for external registries; the password is never kept. */
	registries?: RegistryCredential[];
	/** The compose file of its repository that it runs, and what was said about it (./repository-file). */
	file?: { path: string } & RepositoryAnswers;
	/** What an app's deployment waits for, by its id. */
	holds?: Record<string, Hold>;
	/** Deployment → what runs before one of its services and ends with an error. */
	breaks?: Record<string, string>;
	/** Services of an app that only do their work and end. */
	jobs?: string[];
	/** Those of its own services, and their backups (./disks). */
	disks?: MockDisk[];
	saving?: Saving;
};
export type RepositoryAnswers = {
	settings: Record<string, unknown>;
	values: Record<string, string>;
	managed: Record<string, boolean>;
	/** An update without the backup of its disks. */
	without_backup?: boolean;
};
/** Its disks come first: a backup of them before an update, or those of a restore (./app-backups). */
export type Hold = {
	/** Until then (ms) it waits, and can be canceled. */
	until: number;
	/** No image is new. */
	images?: false;
	fails?: { message: 'backup_failed' | 'restore_failed'; detail: string };
};

/** GitHub App installations linked to a workspace, and the repositories each can see. */
export type MockGithub = {
	installations: GithubInstallation[];
	repositories: Record<number, GithubRepository[]>;
};

export function computeOf(db: MockDb, project: MockProject): MockCompute {
	db.compute ??= {};
	return (db.compute[project.id] ??= {
		ref: projectRef(project),
		services: [],
		runtimes: [],
		deployments: [],
		domains: [],
		runs: {}
	});
}

/** What was added to an environment: each has services and deployments of its own (./addons). */
const addedTo = (db: MockDb, environmentId: string): MockCompute[] =>
	(db.addons ?? [])
		.filter((one) => one.environment_id === environmentId)
		.flatMap((one) => db.compute?.[one.id] ?? []);
/** Whose services stand under `id`: a project's own, or those of something added to it. */
const projectBehind = (db: MockDb, id: string): MockProject | undefined => {
	const addon = db.addons?.find((one) => one.id === id);
	return db.projects.find((p) => p.id === (addon?.project_id ?? id));
};

export function dropCompute(db: MockDb, projectId: string): void {
	if (db.compute) delete db.compute[projectId];
}

/** An environment was deleted: what it ran goes with it (the definitions stay). */
export function dropEnvironmentCompute(db: MockDb, projectId: string, environmentId: string): void {
	const state = db.compute?.[projectId];
	if (!state) return;
	state.runtimes = state.runtimes.filter((r) => r.environment_id !== environmentId);
	state.deployments = state.deployments.filter((d) => d.environment_id !== environmentId);
	state.domains = state.domains.filter((d) => d.environment_id !== environmentId);
	state.disks = state.disks?.filter((d) => d.environment_id !== environmentId);
}

/** Variables changed: running services keep the old values until a restart or a deployment. */
export function markConfigStale(db: MockDb, projectId: string, environmentId: string): void {
	for (const runtime of db.compute?.[projectId]?.runtimes ?? []) {
		if (runtime.environment_id === environmentId && runtime.runtime === 'container')
			runtime.config_stale = runtime.status !== 'not_deployed';
	}
}

// ------------------------------------------------------------------ building blocks

const COMMITS = [
	'Fix cart total rounding',
	'Add QRIS as default method',
	'Cache product list for 60 s',
	'Bump dependencies',
	'Handle expired sessions on checkout',
	'Show shipping estimate',
	'Retry webhook on 5xx',
	'Tune image sizes',
	'Add order export',
	'Fix timezone in reports'
];
const AUTHORS = ['rani', 'dimas', 'sari'];

const hex = (rand: () => number, length: number) =>
	Array.from({ length }, () => Math.floor(rand() * 16).toString(16)).join('');

function hostname(state: MockCompute, env: MockEnvironment, service: string): string {
	return env.kind === 'production'
		? `${service}-${state.ref}.${hosts.apps}`
		: `${service}-${env.name}-${state.ref}.${hosts.apps}`;
}

function image(state: MockCompute, service: string, rand: () => number): string {
	return `registry.${hosts.apps}/${state.ref}/${service}@sha256:${hex(rand, 64)}`;
}

function instance(deploymentId: string, memory: number, startedAgo: number) {
	return {
		id: uuid(),
		deployment_id: deploymentId,
		state: 'running' as const,
		healthy: true,
		restarts: 0,
		started_at: iso(startedAgo),
		memory_bytes: memory,
		cpu_millis: 20 + Math.round(memory / MIB / 8),
		last_exit: null
	};
}

function define(
	state: MockCompute,
	name: string,
	kind: ServiceKind,
	builder: string,
	isStatic = false
): Definition {
	const existing = state.services.find((s) => s.name === name);
	if (existing) return existing;
	const definition = { id: uuid(), name, kind, builder, static: isStatic };
	state.services.push(definition);
	return definition;
}

const appsFound = (state: MockCompute) =>
	state.deployments.find((one) => one.choice)?.choice?.apps ?? [];

/** Of the apps in one repository, those that somebody picked: each is a service from then on. */
function choose(state: MockCompute, names: string[]): void {
	const found = appsFound(state);
	validate([
		['apps', names.every((name) => found.some((one) => one.name === name)), 'invalid_value']
	]);
	if (names.length === 0) return;
	// The one that stood for whatever the builder would find.
	const gone = state.services.filter((one) => !one.root && !names.includes(one.name));
	state.services = state.services.filter((one) => !gone.includes(one));
	state.runtimes = state.runtimes.filter((one) => gone.every(({ id }) => id !== one.service_id));
	for (const one of found)
		if (names.includes(one.name)) define(state, one.name, one.kind, 'node').root = one.root;
}

/** The compose file of its repository that a deployment builds, with what somebody said about it. */
function chooseFile(ctx: Ctx, state: MockCompute, env: MockEnvironment): void {
	const source = (ctx.body.source ?? {}) as Record<string, unknown>;
	const project = ctx.db.projects.find((one) => one.id === env.project_id)!;
	const link = state.repository;
	const file = str(source, 'compose_file') || state.file?.path;
	if (!file || !link) return;
	validate([['source.compose_file', composeIn(link)?.file === file, 'invalid_value']]);
	const own = state.services.some((one) => one.root || one.created_at);
	if ((project.app && !state.file) || own) fail(409, 'conflict');
	if (!state.file) {
		// The one that stood for whatever the builder would find.
		state.services = [];
		state.runtimes = [];
		state.domains = [];
	}
	const values = (source.values ?? {}) as Record<string, string>;
	state.file = {
		path: file,
		settings: { ...state.file?.settings, ...(source.settings as object | undefined) },
		values: { ...state.file?.values, ...values },
		managed: { ...state.file?.managed, ...(source.managed as object | undefined) },
		without_backup: ctx.body.without_backup === true
	};
	for (const [key, value] of Object.entries(values))
		ctx.db.variables.push({
			environment_id: env.id,
			key,
			value,
			managed: false,
			updated_at: now(),
			updated_by: actorOf(ctx.principal!)
		});
}

function runtimeFor(
	state: MockCompute,
	env: MockEnvironment,
	definition: Definition,
	extra: Partial<ServiceRuntime> = {}
): ServiceRuntime {
	const serves = definition.kind === 'web' || definition.kind === 'api';
	const paid = env.kind === 'production';
	const runtime: ServiceRuntime = {
		service_id: definition.id,
		service_name: definition.name,
		kind: definition.kind,
		environment_id: env.id,
		runtime: definition.static ? 'static' : 'container',
		tier: paid ? 'paid' : 'free',
		status: 'not_deployed',
		status_message: null,
		deployment_id: null,
		image: null,
		url: serves ? `https://${hostname(state, env, definition.name)}` : null,
		internal_host: serves ? `${definition.name}.internal` : null,
		replicas: 1,
		resources: definition.static
			? { cpu_millis: 50, memory_bytes: 32 * MIB }
			: paid
				? { cpu_millis: 500, memory_bytes: 512 * MIB }
				: { cpu_millis: 250, memory_bytes: 256 * MIB },
		sleep_after_s: definition.kind === 'worker' || definition.kind === 'cron' || paid ? null : 1800,
		public: serves,
		config_stale: false,
		instances: [],
		last_request_at: null,
		...(definition.kind === 'cron'
			? { schedule: '0 18 * * *', next_run_at: nextRun(), last_run: null }
			: {}),
		...extra
	};
	state.runtimes.push(runtime);
	if (serves) {
		state.domains.push({
			id: uuid(),
			environment_id: env.id,
			service_id: definition.id,
			hostname: hostname(state, env, definition.name),
			kind: 'default',
			status: 'active',
			status_message: null,
			redirect_to: null,
			dns_records: [],
			certificate_expires_at: iso(-62 * DAY),
			checked_at: iso(2 * HOUR),
			created_at: env.created_at
		});
	}
	return runtime;
}

function nextRun(): string {
	const next = new Date();
	next.setUTCHours(18, 0, 0, 0);
	if (next.getTime() <= Date.now()) next.setUTCDate(next.getUTCDate() + 1);
	return next.toISOString();
}

function build(
	state: MockCompute,
	definition: Definition,
	rand: () => number,
	extra: Partial<DeploymentBuild> = {}
): DeploymentBuild {
	return {
		service_id: definition.id,
		service_name: definition.name,
		state: 'succeeded',
		location: 'external',
		builder: definition.builder,
		runtime: definition.static ? 'static' : 'container',
		start: definition.static
			? null
			: definition.builder === 'nextjs'
				? 'next start -p $PORT'
				: null,
		image: image(state, definition.name, rand),
		image_bytes: Math.round((definition.static ? 6 : 40 + rand() * 90) * MIB),
		duration_ms: Math.round((20 + rand() * 70) * SEC),
		reused: false,
		strategy: 'rolling',
		...extra
	};
}

type DeploymentInput = {
	env: MockEnvironment;
	project: MockProject;
	definitions: Definition[];
	ago: number;
	status: DeploymentStatus;
	actor: Actor;
	branch?: string;
	extra?: Partial<Deployment>;
};

function deploy(state: MockCompute, rand: () => number, input: DeploymentInput): Deployment {
	const { env, project, definitions, ago, status, actor } = input;
	const numbers = state.deployments.filter((d) => d.environment_id === env.id).map((d) => d.number);
	const done = status === 'ready' || status === 'failed' || status === 'canceled';
	const total = Math.round((45 + rand() * 80) * SEC);
	let message = COMMITS[Math.floor(rand() * COMMITS.length)] ?? 'Update';
	if (shop()) {
		// No two deployments of one environment with the same title.
		const used = new Set(
			state.deployments.filter((d) => d.environment_id === env.id).map((d) => d.git?.message)
		);
		if (used.has(message))
			message = ['Add discount codes', ...COMMITS].find((m) => !used.has(m)) ?? message;
	}
	const item: Deployment = {
		id: uuid(Date.now() - ago),
		number: Math.max(0, ...numbers) + 1,
		project_id: project.id,
		environment_id: env.id,
		status,
		status_message: null,
		status_detail: null,
		source: { type: actor.type === 'token' ? 'upload' : 'images' },
		trigger: 'api',
		git: {
			repository: `acme/${project.slug}`,
			sha: hex(rand, 40),
			branch: input.branch ?? (env.kind === 'production' ? 'main' : env.name),
			message,
			author: AUTHORS[Math.floor(rand() * AUTHORS.length)] ?? 'rani',
			pull_request: env.kind === 'production' ? null : 40 + Math.floor(rand() * 60)
		},
		builds: definitions.map((d) => build(state, d, rand)),
		migrations: { database_id: null, pending: [], applied_count: 0, destructive: false },
		release_command: null,
		awaited_images: null,
		approval_id: null,
		schema_newer: false,
		created_by: actor,
		created_at: iso(ago),
		started_at: iso(ago - 2 * SEC),
		finished_at: done ? iso(ago - total) : null,
		...input.extra
	};
	state.deployments.unshift(item);
	return item;
}

/**
 * After a restore on a new server (self-host.md), the images that were in the old server's own
 * registry are gone: the services wait for a deployment. Tests ask for it once with
 * `sessionStorage['oxarium-mock-image-lost'] = '1'`; the next deployment brings them back.
 */
function loseImages(state: MockCompute, environmentId: string): void {
	if (typeof sessionStorage === 'undefined') return;
	if (sessionStorage.getItem('oxarium-mock-image-lost') !== '1') return;
	sessionStorage.removeItem('oxarium-mock-image-lost');
	for (const runtime of state.runtimes) {
		if (runtime.environment_id !== environmentId || !runtime.deployment_id) continue;
		if (runtime.kind === 'cron') continue;
		runtime.status = 'failed';
		runtime.status_message = 'image_lost';
		runtime.instances = [];
	}
}

/** Makes `deployment` the one that runs: every service it built gets its image and instances. */
function activate(state: MockCompute, deployment: Deployment, sleeping: string[] = []): void {
	const startedAgo = Date.now() - Date.parse(deployment.finished_at ?? deployment.created_at);
	for (const built of deployment.builds) {
		const runtime = state.runtimes.find(
			(r) => r.environment_id === deployment.environment_id && r.service_id === built.service_id
		);
		if (!runtime) continue;
		runtime.deployment_id = deployment.id;
		runtime.image = built.image;
		runtime.status_message = null;
		runtime.config_stale = false;
		const definition = state.services.find((one) => one.id === built.service_id);
		if (definition && deployment.source.type !== 'compose') {
			// Two at once would write to one disk.
			if (mountDisks(state, deployment.environment_id, definition) > 0)
				Object.assign(runtime, { max_replicas: 1, replicas: Math.min(1, runtime.replicas) });
			else if (runtime.max_replicas === 1) runtime.max_replicas = 10;
		}
		if (runtime.kind === 'cron') {
			runtime.status = 'scheduled';
			runtime.instances = [];
		} else if (state.jobs?.includes(runtime.service_id)) {
			Object.assign(runtime, { status: 'stopped', ended: true, instances: [] });
		} else if (sleeping.includes(runtime.service_name)) {
			runtime.status = 'sleeping';
			runtime.instances = [];
			runtime.last_request_at = iso(3 * HOUR);
		} else {
			// A stable share per service, so cards do not all show the same bar.
			const share =
				0.28 + (runtime.service_id.charCodeAt(runtime.service_id.length - 1) % 9) * 0.06;
			const sample = shop() ? SHOP_MEMORY_MIB[runtime.service_name] : undefined;
			const used =
				sample !== undefined ? sample * MIB : Math.round(runtime.resources.memory_bytes * share);
			runtime.status = 'running';
			runtime.instances = Array.from({ length: Math.max(1, runtime.replicas) }, () =>
				instance(deployment.id, used, startedAgo)
			);
			runtime.last_request_at = runtime.url ? iso(2 * MIN) : null;
		}
	}
}

/** Fills the demo workspace: four projects in four different situations. */
const DEMO_INSTALLATION = 48211734;
/** The installation a mocked "Install the GitHub App" round trip brings back. */
const NEW_INSTALLATION = 51877402;
/** The real state is signed and single-use; the mock's only names the workspace. */
const INSTALL_STATE = 'mock-state-';
/** compute.md, tiers and sizing. */
const FREE_TIER = { replicas: 1, cpu_millis: 250, memory_bytes: 256 * 1024 ** 2 };
const PAID_TIER = { replicas: 10, cpu_millis: 4000, memory_bytes: 8 * 1024 ** 3 };
/** What the mocked GitHub sends back after the manifest was submitted. */
export const APP_CODE = 'mock-app-code';
export const APP_STATE = 'mock-app-state';
const PREVIEW_LIMIT = 10;

export function seedDemoCompute(db: MockDb): void {
	db.compute = {};
	db.github = {};
	const owner = db.accounts[0];
	const developer = db.accounts[2] ?? owner;
	const token = db.tokens[0];
	if (!owner || !developer) return;
	const people: Actor[] = [
		{ type: 'account', id: owner.id, name: owner.name },
		{ type: 'account', id: developer.id, name: developer.name }
	];
	const agent: Actor | undefined = token && { type: 'token', id: token.id, name: token.name };
	const pick = (rand: () => number) => people[Math.floor(rand() * people.length)] ?? people[0];
	const envs = (project: MockProject) => db.environments.filter((e) => e.project_id === project.id);
	const named = (name: string) => db.projects.find((p) => p.name === name);

	// Storefront: four services in production, previews on the free tier, one deploy in flight.
	const storefront = named('Storefront');
	if (storefront) {
		const rand = random(11);
		const state = computeOf(db, storefront);
		// Its repository deploys on push; the workspace installed the GitHub App on one account.
		db.github_app = {
			app_id: 918_274,
			slug: 'oxarium-acme',
			html_url: 'https://github.com/apps/oxarium-acme',
			registered_at: iso(41 * DAY)
		};
		db.github = {
			[storefront.workspace_id]: {
				installations: [
					{
						installation_id: DEMO_INSTALLATION,
						workspace_id: storefront.workspace_id,
						account_login: 'acme-id',
						account_type: 'Organization',
						repository_selection: 'selected',
						suspended: false,
						linked_at: iso(40 * DAY)
					}
				],
				repositories: {
					[DEMO_INSTALLATION]: [
						{ full_name: 'acme-id/storefront', private: true, default_branch: 'main' },
						{ full_name: 'acme-id/checkout', private: true, default_branch: 'main' },
						{ full_name: 'acme-id/search-api', private: true, default_branch: 'main' },
						{ full_name: 'acme-id/billing-api', private: true, default_branch: 'develop' },
						{ full_name: 'acme-id/design-system', private: false, default_branch: 'main' },
						{ full_name: 'acme-id/docs', private: false, default_branch: 'main' }
					]
				}
			}
		};
		state.registries = [{ host: 'ghcr.io', username: 'acme-id-bot', updated_at: iso(21 * DAY) }];
		state.repository = {
			provider: 'github',
			installation_id: DEMO_INSTALLATION,
			repository: 'acme-id/storefront',
			production_branch: 'main',
			previews: 'pull_requests',
			linked_by: people[0] ?? { type: 'system', id: null, name: 'System' },
			linked_at: iso(38 * DAY)
		};
		const web = define(state, 'web', 'web', 'nextjs');
		const api = define(state, 'api', 'api', 'bun');
		const worker = define(state, 'worker', 'worker', 'bun');
		const nightly = define(state, 'nightly-report', 'cron', 'bun');
		for (const env of envs(storefront)) {
			const prod = env.kind === 'production';
			const definitions = prod ? [web, api, worker, nightly] : [web, api];
			for (const definition of definitions) runtimeFor(state, env, definition);
			if (prod) {
				const front = state.runtimes.find(
					(r) => r.environment_id === env.id && r.service_id === web.id
				);
				if (front) front.replicas = 2;
			}
			const count = prod ? 7 : 3;
			let latest: Deployment | undefined;
			for (let i = count - 1; i >= 0; i -= 1) {
				latest = deploy(state, rand, {
					env,
					project: storefront,
					definitions,
					ago: (i * 1.6 + rand()) * DAY + 25 * MIN,
					status: 'ready',
					actor: pick(rand)
				});
			}
			if (latest) activate(state, latest, prod ? [] : ['api']);
			if (latest && prod) {
				// What the current release did to the database: a lock hazard (#28) and a
				// destructive file that ran after the switch (#27).
				latest.migrations = {
					database_id: uuid(Date.now() - 30 * DAY),
					applied_count: 12,
					destructive: true,
					pending: [
						{
							name: '0013_orders_customer_index.sql',
							sha256: hex(rand, 64),
							destructive: false,
							transactional: true,
							findings: [],
							warnings: [
								{
									line: 1,
									kind: 'index_without_concurrently',
									statement: 'CREATE INDEX orders_customer_idx ON orders (customer_id)',
									suggestion:
										'CREATE INDEX CONCURRENTLY orders_customer_idx ON orders (customer_id), in a file of its own (it cannot run in a transaction)'
								}
							],
							findings_count: 0,
							warnings_count: 1
						},
						{
							name: '0014_drop_orders_legacy_total.sql',
							sha256: hex(rand, 64),
							destructive: true,
							transactional: true,
							findings: [
								{ line: 1, kind: 'drop', statement: 'ALTER TABLE orders DROP COLUMN legacy_total' }
							],
							warnings: [],
							findings_count: 1,
							warnings_count: 0
						}
					],
					after_switch: ['0014_drop_orders_legacy_total.sql'],
					after_switch_state: 'done',
					after_switch_error: null
				};
			}
			if (prod) {
				const key = `${env.id}/${nightly.id}`;
				state.runs[key] = Array.from({ length: 6 }, (_, i) => {
					const at = Date.parse(nextRun()) - (i + 1) * DAY;
					return {
						scheduled_for: new Date(at).toISOString(),
						started_at: new Date(at + 2 * SEC).toISOString(),
						finished_at: new Date(at + (40 + i * 3) * SEC).toISOString(),
						state: i === 3 ? ('failed' as const) : ('succeeded' as const),
						exit_code: i === 3 ? 1 : 0,
						trigger: 'schedule' as const
					};
				});
				const cron = state.runtimes.find(
					(r) => r.environment_id === env.id && r.service_id === nightly.id
				);
				if (cron) cron.last_run = state.runs[key]?.[0] ?? null;
				state.domains.push(
					customDomain(state, env, web, 'toko.example.com', 'active', 20 * DAY),
					customDomain(state, env, api, 'api.toko.example.com', 'pending_dns', 40 * MIN)
				);
			} else if (env.name !== 'preview') {
				// In flight: it builds, releases and goes live while you watch.
				deploy(state, rand, {
					env,
					project: storefront,
					definitions,
					ago: 4 * SEC,
					status: 'building',
					actor: agent ?? pick(rand),
					extra: {
						trigger: 'github_pull_request',
						source: { type: 'git' },
						builds: definitions.map((d) =>
							build(state, d, rand, {
								state: 'pending',
								location: 'platform',
								image: null,
								image_bytes: null,
								duration_ms: null,
								strategy: null
							})
						)
					}
				});
			}
		}
	}

	// Checkout: the last production deploy failed its health check; the one before still serves.
	const checkout = named('Checkout');
	if (checkout) {
		const rand = random(23);
		const state = computeOf(db, checkout);
		const web = define(state, 'web', 'web', 'vite', true);
		const api = define(state, 'api', 'api', 'go');
		for (const env of envs(checkout)) {
			const definitions = [web, api];
			for (const definition of definitions) runtimeFor(state, env, definition);
			let latest: Deployment | undefined;
			for (let i = 3; i >= 1; i -= 1) {
				latest = deploy(state, rand, {
					env,
					project: checkout,
					definitions,
					ago: (i * 2 + rand()) * DAY,
					status: 'ready',
					actor: pick(rand)
				});
			}
			if (latest) activate(state, latest);
			if (env.kind === 'production') {
				deploy(state, rand, {
					env,
					project: checkout,
					definitions,
					ago: 50 * MIN,
					status: 'failed',
					actor: pick(rand),
					extra: {
						status_message: 'unhealthy',
						status_detail: NO_KEY
					}
				});
			} else {
				markConfigStale(db, checkout.id, env.id);
			}
		}
	}

	// Search: one small API, nothing else.
	const search = named('Search');
	if (search) {
		const rand = random(37);
		const state = computeOf(db, search);
		// Its code is on a Git server of the workspace's own, which tells of each push.
		state.repository = {
			provider: 'git',
			installation_id: null,
			repository: 'acme/search',
			production_branch: 'main',
			previews: 'off',
			git: {
				url: 'ssh://git@git.example.com:2222/acme/search',
				auth: 'key',
				username: null,
				public_key: publicKey(search.slug),
				host_key: { type: 'ssh-ed25519', fingerprint: FINGERPRINT, learned: true },
				webhook: {
					url: `${hosts.console}/webhooks/git/${uuid(Date.now() - 9 * DAY)}`,
					last_at: iso(4 * DAY),
					last_result: 'deployed'
				}
			},
			linked_by: people[0] ?? { type: 'system', id: null, name: 'System' },
			linked_at: iso(9 * DAY)
		};
		const api = define(state, 'api', 'api', 'rust');
		for (const env of envs(search)) {
			runtimeFor(state, env, api);
			const first = deploy(state, rand, {
				env,
				project: search,
				definitions: [api],
				ago: 4 * DAY,
				status: 'ready',
				actor: pick(rand)
			});
			activate(state, first, env.kind === 'production' ? [] : ['api']);
		}
	}
	// "Billing API" has no services: the first-run state.
}

function customDomain(
	state: MockCompute,
	env: MockEnvironment,
	definition: Definition,
	name: string,
	status: Domain['status'],
	ago: number
): Domain {
	const active = status === 'active';
	const verified = status !== 'pending_verification';
	return {
		id: uuid(),
		environment_id: env.id,
		service_id: definition.id,
		hostname: name,
		kind: 'custom',
		status,
		status_message: null,
		redirect_to: null,
		dns_records: [
			{
				type: 'TXT',
				name: `_oxarium.${name}`,
				value: `oxarium-verify=${uuid().replace(/-/g, '').slice(0, 24)}`,
				purpose: 'ownership',
				found: verified
			},
			{
				type: 'CNAME',
				name,
				value: hostname(state, env, definition.name),
				purpose: 'routing',
				found: active
			}
		],
		certificate_expires_at: active ? iso(-70 * DAY) : null,
		checked_at: iso(Math.min(ago, 3 * MIN)),
		created_at: iso(ago)
	};
}

// ------------------------------------------------------------------ simulation

/** Hostnames the mock's certificate authority refuses, by their first label. */
const CA_REFUSES: [label: string, reason: 'acme_failed' | 'caa_forbids'][] = [
	['refused', 'acme_failed'],
	['caa', 'caa_forbids']
];
/** A refused domain may be checked again once an hour (compute.md "Budget"). */
const REISSUE_EVERY_S = 3_600;

/** How long each stage of a deployment takes in the mock. */
const STAGES: [status: DeploymentStatus, until: number][] = [
	['queued', 2 * SEC],
	['building', 14 * SEC],
	['planned', 15 * SEC],
	['migrating', 17 * SEC],
	['releasing', 23 * SEC]
];
const MOVING = new Set<DeploymentStatus>([
	'queued',
	'building',
	'planned',
	'migrating',
	'releasing'
]);
const START_MS = 6 * SEC;
/** An app's services come up one after the other; each takes this long. */
const APP_SERVICE_MS = 3 * SEC;
/** An app's update has every image fetched before it stops anything; each takes this long. */
const APP_IMAGE_MS = 3 * SEC;
/** When the images of a deployment are built. */
export const BUILT_AFTER = 14 * SEC;
/** The app deployment whose last service will not come up (./apps). */
const APP_FAILS = 'mock: does not come up';

/** A version that ends at its start, and what it has printed. That stands in the deployment's log only. */
const NO_KEY = 'service `api`: exited with code 2';
const NO_KEY_SAYS = ['listening on :8080', 'panic: MIDTRANS_SERVER_KEY is not set'];

type AppService = {
	name: string;
	kind: ServiceKind;
	image: string;
	disk: boolean;
	job?: boolean;
	memory?: number;
	/** Out of the project's repository. */
	built?: boolean;
};

/** What a compose file lists, as services of its project and as what one deployment brings of them. */
export function fitApp(
	state: MockCompute,
	env: MockEnvironment,
	services: AppService[]
): { definitions: Definition[]; builds: DeploymentBuild[] } {
	const rand = random(Date.now() % 100_000);
	const definitions = services.map((one) =>
		define(state, one.name, one.kind, one.built ? 'dockerfile' : 'image')
	);
	state.jobs = definitions.filter((_, i) => services[i].job).map((one) => one.id);
	for (const [i, definition] of definitions.entries())
		if (!state.runtimes.some((r) => r.environment_id === env.id && r.service_id === definition.id))
			// Without a limit in its file it takes what the server has (apps.md "Memory and CPU"), and
			// with a disk of its own it can only run once.
			runtimeFor(state, env, definition, {
				max_replicas: services[i].disk ? 1 : 10,
				resources: {
					cpu_millis: 250,
					memory_bytes: (services[i].memory ?? 256) * MIB,
					cpu_max_millis: null,
					memory_max_bytes: null
				}
			});
	const builds = definitions.map((definition, i) =>
		services[i].built
			? build(state, definition, rand, { location: 'platform', duration_ms: 3_400, strategy: null })
			: build(state, definition, rand, {
					state: 'pending',
					builder: null,
					image: `${services[i].image}@sha256:${hex(rand, 64)}`,
					duration_ms: null,
					strategy: null
				})
	);
	return { definitions, builds };
}

/**
 * An app from a compose file: nothing is built, its images are downloaded and started in the
 * order of `depends_on`.
 */
export function deployApp(
	db: MockDb,
	project: MockProject,
	env: MockEnvironment,
	services: AppService[],
	actor: Actor,
	fails = false,
	hold?: Hold
): Deployment {
	const state = computeOf(db, project);
	const { definitions, builds } = fitApp(state, env, services);
	const deployment = deploy(state, random(Date.now() % 100_000), {
		env,
		project,
		definitions,
		ago: 0,
		status: 'queued',
		actor,
		extra: {
			source: { type: 'compose' },
			git: null,
			migrations: null,
			status_detail: fails ? APP_FAILS : null,
			builds,
			started_at: now(),
			finished_at: null
		}
	});
	if (hold) (state.holds ??= {})[deployment.id] = hold;
	return deployment;
}

function tickApp(state: MockCompute, item: Deployment): void {
	const hold = state.holds?.[item.id];
	if (hold && Date.now() < hold.until) {
		item.status = 'planned';
		return;
	}
	if (hold?.fails) {
		item.status = 'failed';
		item.status_message = hold.fails.message;
		item.status_detail = hold.fails.detail;
		item.finished_at = now();
		for (const entry of item.builds) entry.state = 'skipped';
		return;
	}
	const update = state.deployments.some(
		(one) => one.environment_id === item.environment_id && one.status === 'ready'
	);
	const needed = hold?.images === false ? 0 : new Set(item.builds.map((entry) => entry.image)).size;
	const waited = Date.now() - Math.max(Date.parse(item.created_at), hold?.until ?? 0) - SEC;
	if (waited < 0) return;
	item.status = 'releasing';
	const age = update ? waited - needed * APP_IMAGE_MS : waited;
	item.awaited_images = age < 0 ? { held: Math.floor(waited / APP_IMAGE_MS), needed } : null;
	if (age < 0) return;
	const fails = item.status_detail === APP_FAILS;
	for (const [i, entry] of item.builds.entries()) {
		const since = age - i * APP_SERVICE_MS;
		const runtime = state.runtimes.find(
			(r) => r.environment_id === item.environment_id && r.service_id === entry.service_id
		);
		if (since < 0 || !runtime) continue;
		const up = since >= APP_SERVICE_MS;
		if (up && entry.service_name === state.breaks?.[item.id]) {
			const service = entry.service_name.replace(/-release$/, '');
			Object.assign(runtime, { status: 'failed', status_message: 'crash_loop' });
			entry.state = 'failed';
			Object.assign(item, {
				status: 'failed',
				status_message: 'release_command_failed',
				status_detail: `service \`${service}\`: the release command exited with code 1`,
				finished_at: now()
			});
			return;
		}
		if (up && fails && i === item.builds.length - 1) {
			runtime.status = 'failed';
			runtime.status_message = 'unhealthy';
			entry.state = 'failed';
			item.status = 'failed';
			item.status_message = 'unhealthy';
			item.status_detail = `${entry.service_name}: no answer on its port after 120 s`;
			item.finished_at = now();
			return;
		}
		entry.state = 'succeeded';
		entry.strategy = update ? 'recreate' : 'rolling';
		if (runtime.deployment_id !== item.id) {
			runtime.status = up ? 'running' : 'starting';
			runtime.status_message = null;
		}
	}
	if (age < item.builds.length * APP_SERVICE_MS) return;
	item.status = 'ready';
	item.finished_at = now();
	activate(state, item);
}

/** Moves deployments, restarts, cron runs and domain checks along. Called before every request. */
export function tickCompute(db: MockDb): void {
	for (const state of Object.values(db.compute ?? {})) {
		for (const item of state.deployments) {
			if (!MOVING.has(item.status)) continue;
			const file = item.source.compose_file;
			if (item.source.type === 'compose' || (file && item.builds.length > 0)) {
				tickApp(state, item);
				continue;
			}
			const age = Date.now() - Date.parse(item.started_at ?? item.created_at);
			const link = item.source.type === 'git' ? state.repository : undefined;
			const chosen = Boolean(file) || state.services.some((one) => one.root);
			const looks = link?.git && !item.git?.author && age >= FETCHED_AFTER;
			if (looks && !fetched(link, item, chosen)) continue;
			if (file) {
				// What it lists stands there once it is built (./repository-file).
				item.status = age < 2 * SEC ? 'queued' : 'building';
				continue;
			}
			const stage = STAGES.find(([, until]) => age < until)?.[0];
			const built = age >= 14 * SEC || item.source.type === 'deployment';
			const before = item.builds.every((entry) => entry.state === 'succeeded');
			for (const [i, entry] of item.builds.entries()) {
				if (entry.reused || entry.state === 'succeeded') continue;
				// One service after the other, like a build on a small builder.
				const share = (14 * SEC - 2 * SEC) / item.builds.length;
				const from = 2 * SEC + i * share;
				if (built || age >= from + share) {
					entry.state = 'succeeded';
					entry.duration_ms = Math.round(share);
					entry.image_bytes ??= 64 * MIB;
					entry.image ??= `registry.${hosts.apps}/${state.ref}/${entry.service_name}@sha256:${uuid().replace(/-/g, '').repeat(2)}`;
				} else if (age >= from) entry.state = 'building';
			}
			if (link?.git && built && !before && !builtWith(db, link, item)) continue;
			const hold = built ? state.holds?.[item.id] : undefined;
			if (hold && Date.now() < hold.until) {
				item.status = 'planned';
				continue;
			}
			if (hold?.fails) {
				Object.assign(item, {
					status: 'failed',
					status_message: hold.fails.message,
					status_detail: hold.fails.detail,
					finished_at: now()
				});
				continue;
			}
			if (stage) {
				item.status = stage;
				continue;
			}
			if (link?.git && !startedWith(db, link, item)) continue;
			// Two of a service with a disk never run side by side: the old one stops first.
			const update = state.deployments.some(
				(one) => one.environment_id === item.environment_id && one.status === 'ready'
			);
			for (const entry of item.builds) {
				const { config } = state.services.find((one) => one.id === entry.service_id) ?? {};
				const keeps = Object.keys(config?.disks ?? {}).length > 0;
				entry.strategy = update && keeps ? 'recreate' : 'rolling';
			}
			item.status = 'ready';
			item.finished_at = now();
			activate(state, item);
		}
		for (const runtime of state.runtimes) {
			if (runtime.status !== 'starting') continue;
			const since = Date.parse(runtime.instances[0]?.started_at ?? now());
			if (Date.now() - since < START_MS) continue;
			runtime.status = 'running';
			for (const one of runtime.instances) {
				one.state = 'running';
				one.healthy = true;
			}
		}
		for (const runs of Object.values(state.runs)) {
			const run = runs[0];
			if (run?.state !== 'running' || !run.started_at) continue;
			if (Date.now() - Date.parse(run.started_at) < 8 * SEC) continue;
			run.state = 'succeeded';
			run.exit_code = 0;
			run.finished_at = now();
		}
		for (const domain of state.domains) {
			if (domain.status !== 'issuing' || !domain.checked_at) continue;
			if (Date.now() - Date.parse(domain.checked_at) < 6 * SEC) continue;
			// The mock's certificate authority refuses two names, to show what a refusal looks like.
			const refusal = CA_REFUSES.find(([label]) => domain.hostname.startsWith(`${label}.`));
			if (refusal) {
				domain.status = 'failed';
				domain.status_message = refusal[1];
				domain.checked_at = now();
				continue;
			}
			domain.status = 'active';
			domain.certificate_expires_at = iso(-90 * DAY);
		}
	}
}

// ------------------------------------------------------------------ logs

const RUNTIME_LINES: [stream: LogStream, line: string][] = [
	['stdout', 'GET /api/products 200 12ms'],
	['stdout', 'GET /api/cart 200 8ms'],
	['stdout', 'POST /api/checkout 201 143ms'],
	['stdout', 'GET /healthz 200 1ms'],
	['stdout', 'cache miss products:list'],
	['stdout', 'GET /api/orders/8821 404 4ms'],
	['stdout', 'session refreshed user=4f2a'],
	['stdout', 'webhook payment.paid delivered in 212ms'],
	['stderr', 'POST /api/checkout 502 upstream timed out after 10000ms'],
	['stdout', 'pool: 3 idle, 1 active connections'],
	['stderr', 'warn: slow query 812ms SELECT * FROM orders WHERE status = $1'],
	['system', 'instance woke in 1.4 s']
];
/** What a database or a queue that was added to the project says of its day. */
const ADDED_LINES: typeof RUNTIME_LINES = [
	['stdout', 'ready to accept connections'],
	['stdout', 'connection accepted'],
	['stdout', 'connection closed'],
	['stdout', 'data written to disk'],
	['stderr', 'warn: a client left without saying goodbye'],
	['system', 'instance started']
];

/** One line per slot of absolute time, so the same moment shows the same line on every request. */
function runtimeLogs(all: ServiceRuntime[], environmentId: string, since: number, until: number) {
	const runtimes = all.filter(
		(r) => r.environment_id === environmentId && r.deployment_id && r.kind !== 'cron'
	);
	const lines: LogLine[] = [];
	const SLOT = 20 * SEC;
	for (const runtime of runtimes) {
		const seed = [...runtime.service_id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
		// Bounded like the real scan: never more than the newest slots of the range.
		const first = Math.max(Math.floor(since / SLOT), Math.floor(until / SLOT) - 1500);
		for (let slot = Math.floor(until / SLOT); slot >= first; slot -= 1) {
			const rand = random(seed * 977 + slot);
			if (rand() < (runtime.status === 'sleeping' ? 0.92 : 0.35)) continue;
			// Mostly ordinary output; errors and platform notes are the exception.
			const roll = rand();
			const kind = roll < 0.05 ? 'stderr' : roll < 0.07 ? 'system' : 'stdout';
			const pool = (runtime.addon ? ADDED_LINES : RUNTIME_LINES).filter(
				([stream]) => stream === kind
			);
			const [stream, line] = pool[Math.floor(rand() * pool.length)] ?? ['stdout', ''];
			const ts = slot * SLOT + Math.floor(rand() * SLOT);
			if (ts < since || ts > until) continue;
			lines.push({
				ts: new Date(ts).toISOString(),
				stream,
				service_id: runtime.service_id,
				service_name: runtime.service_name,
				instance_id: runtime.instances[0]?.id ?? null,
				deployment_id: runtime.deployment_id,
				line
			});
		}
	}
	return lines.sort((a, b) => b.ts.localeCompare(a.ts));
}

/** One page of `lines`, from the cursor on. */
function logPage(ctx: Ctx, lines: LogLine[]) {
	const query = ctx.url.searchParams;
	const from = Number(query.get('cursor')) || 0;
	const to = from + Math.min(1000, Math.max(1, Number(query.get('limit')) || 200));
	const more = to < lines.length;
	return json(200, {
		data: lines.slice(from, to),
		next_cursor: more ? String(to) : null,
		complete: !more
	});
}

function buildLogs(item: Deployment, link?: RepositoryLink): LogLine[] {
	const start = Date.parse(item.started_at ?? item.created_at);
	const lines: LogLine[] = [];
	let at = start;
	const say = (stream: LogStream, service: DeploymentBuild | null, line: string, step = 900) => {
		at += step;
		lines.push({
			ts: new Date(at).toISOString(),
			stream,
			service_id: service?.service_id ?? null,
			service_name: service?.service_name ?? null,
			instance_id: null,
			deployment_id: item.id,
			line
		});
	};
	if (item.source.type === 'deployment') {
		say('system', null, 'Reusing the images of an earlier deployment; nothing to build');
	}
	if (item.source.type === 'git' && item.git) {
		const { repository, sha, branch } = item.git;
		say('build', null, `Fetching ${repository}`, 400);
		if (sha) say('build', null, `Fetched ${sha.slice(0, 7)}${branch ? ` of ${branch}` : ''}`, 700);
	}
	if (item.status_message === 'source_fetch_failed' || item.status_message === 'detection_failed') {
		say('build', null, item.status_detail ?? '', 300);
		return lines;
	}
	const file = item.source.compose_file;
	if (file && item.builds.length === 0 && link && item.git?.author) {
		const built = offered(link)?.services.filter((one) => one.built && one.started) ?? [];
		for (const { name } of built) {
			const of = { service_name: name, service_id: null } as unknown as DeploymentBuild;
			say('build', of, `Detected dockerfile in ${file}`);
			say('build', of, 'Installing dependencies', 1_400);
		}
	}
	for (const entry of item.builds) {
		// An image of somebody else is not built here.
		if (entry.reused || entry.state === 'pending' || entry.builder === null) continue;
		say('build', entry, `Detected ${entry.builder} (${entry.runtime ?? 'container'})`);
		say('build', entry, 'Restoring layer cache');
		say('build', entry, 'Installing dependencies', 2_400);
		// The one that failed fetched everything anew: an output longer than a page.
		if (item.status === 'failed' && entry === item.builds[0])
			for (let i = 1; i <= 600; i += 1) say('build', entry, `Fetched ${i} of 600 packages`, 5);
		if (entry.state === 'building') continue;
		say('build', entry, 'Building', 3_800);
		if (entry.state === 'failed') {
			for (const line of (item.status_detail ?? '').split('\n')) say('build', entry, line, 300);
			return lines;
		}
		say(
			'build',
			entry,
			`Pushed ${entry.image?.split('@')[1]?.slice(0, 19) ?? 'image'} (${Math.round((entry.image_bytes ?? 0) / MIB)} MiB)`
		);
	}
	const reached = (status: DeploymentStatus) =>
		['migrating', 'releasing', 'ready'].indexOf(item.status) >=
		['migrating', 'releasing', 'ready'].indexOf(status);
	if (item.status === 'failed' && item.status_detail) {
		say('system', null, 'Starting new instances');
		const api = item.builds.find((entry) => entry.service_name === 'api') ?? null;
		if (item.status_detail === NO_KEY)
			for (const line of NO_KEY_SAYS) say('stderr', api, line, 300);
		say('system', null, item.status_detail, 300);
		say('system', null, 'New instances removed');
		return lines;
	}
	if (reached('migrating')) say('system', null, 'No pending migrations');
	if (reached('releasing')) say('system', null, 'Starting new instances', 1_200);
	if (item.status === 'ready') {
		say('system', null, 'Health checks passed', 3_000);
		say('system', null, 'Routes switched; old instances drained');
	}
	return lines;
}

// ------------------------------------------------------------------ routes

/** prd.md "Cloud plans": an account runs at most this many Free projects at once. */
const FREE_ACTIVE_PROJECTS = 2;

/**
 * A project runs while a deployed service of it with instances is not paused, or a database
 * of it is not archived.
 */
const runsNow = (db: MockDb, project: MockProject) =>
	(db.compute?.[project.id]?.runtimes ?? []).some(
		(r) => r.deployment_id !== null && r.replicas > 0 && r.status !== 'paused'
	) ||
	db.databases.some(
		(d) =>
			d.kind === 'project' && d.project_id === project.id && (d.status as string) !== 'archived'
	);

/**
 * compute.md "Plan limits", Free safety: starting one more Free project than the account may
 * run is `409 free_active_limit`, whose `detail` names the running ones. A project already
 * running is never refused, and Pro workspaces do not count. Cloud only.
 */
export function freeActiveLimit(db: MockDb, project: MockProject): void {
	if (!db.cloud || planNameOf(db, project.workspace_id) !== 'free' || runsNow(db, project)) return;
	const owner = db.memberships.find(
		(m) => m.workspace_id === project.workspace_id && m.role === 'owner'
	)?.account_id;
	const owned = db.memberships
		.filter((m) => m.account_id === owner && m.role === 'owner')
		.map((m) => m.workspace_id)
		.filter((id) => planNameOf(db, id) === 'free');
	const running = db.projects.filter(
		(p) => owned.includes(p.workspace_id) && p.id !== project.id && runsNow(db, p)
	);
	if (running.length < FREE_ACTIVE_PROJECTS) return;
	const names = running.map(
		(p) => `${db.workspaces.find((w) => w.id === p.workspace_id)?.name} / ${p.name}`
	);
	throw new Problem(409, 'free_active_limit', undefined, {
		detail: `Running now: ${names.join(', ')}`
	});
}

function scope(ctx: Ctx, min: 'viewer' | 'developer' | 'admin' = 'viewer') {
	const { env, project } = environmentById(ctx, ctx.params.environment ?? '');
	requireRole(ctx, project.workspace_id, min);
	return { env, project, state: computeOf(ctx.db, project) };
}

/** Finds the project that owns a deployment or a domain and checks the caller's role. */
function owning<T extends { id: string }>(
	ctx: Ctx,
	pick: (state: MockCompute) => T[],
	id: string,
	min: 'viewer' | 'developer' | 'admin'
): { item: T; state: MockCompute; project: MockProject } {
	for (const [projectId, state] of Object.entries(ctx.db.compute ?? {})) {
		const item = pick(state).find((candidate) => candidate.id === id);
		const project = projectBehind(ctx.db, projectId);
		if (item && project) {
			requireRole(ctx, project.workspace_id, min);
			return { item, state, project };
		}
	}
	return fail(404, 'not_found');
}

function runtimeOf(ctx: Ctx, min: 'viewer' | 'developer' | 'admin') {
	const found = scope(ctx, min);
	for (const state of [found.state, ...addedTo(ctx.db, found.env.id)]) {
		const runtime = state.runtimes.find(
			(r) => r.environment_id === found.env.id && r.service_id === ctx.params.service
		);
		if (runtime) return { ...found, state, runtime };
	}
	return fail(404, 'not_found');
}

/** A new deployment that reuses the images of `from` (rollback, promote, restart). */
function redeploy(
	ctx: Ctx,
	state: MockCompute,
	from: Deployment,
	env: MockEnvironment,
	kind: 'rollback' | 'promote' | 'restart'
): Deployment {
	const numbers = state.deployments.filter((d) => d.environment_id === env.id).map((d) => d.number);
	for (const other of state.deployments) {
		if (
			other.environment_id === env.id &&
			(other.status === 'queued' || other.status === 'building')
		)
			other.status = 'superseded';
	}
	const next: Deployment = {
		...from,
		id: uuid(),
		number: Math.max(0, ...numbers) + 1,
		environment_id: env.id,
		status: 'migrating',
		status_message: null,
		status_detail: null,
		source: { type: 'deployment', deployment_id: from.id, kind },
		trigger: 'api',
		builds: from.builds.map((entry) => ({
			...entry,
			reused: true,
			duration_ms: null,
			strategy: null
		})),
		approval_id: null,
		schema_newer: false,
		// What the code needs was read when it was built.
		needs: null,
		created_by: actorOf(ctx.principal!),
		created_at: now(),
		// No build: start the clock where migrations would begin.
		started_at: new Date(Date.now() - 15 * SEC).toISOString(),
		finished_at: null
	};
	state.deployments.unshift(next);
	return next;
}

/** What serves, once more, when `hold` is over: on the disks of a restore (./app-disks). */
export function startAgain(
	ctx: Ctx,
	state: MockCompute,
	env: MockEnvironment,
	hold: Hold
): Deployment {
	const from = state.deployments.find(
		(one) => one.environment_id === env.id && one.status === 'ready'
	);
	if (!from) return fail(409, 'conflict');
	const next = redeploy(ctx, state, from, env, 'restart');
	(state.holds ??= {})[next.id] = hold;
	return Object.assign(next, {
		status: 'planned',
		started_at: new Date(hold.until - 15 * SEC).toISOString()
	});
}

const HOSTNAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const SERVICE_NAME = /^[a-z][a-z0-9-]{0,19}$/;
const KINDS = ['web', 'api', 'worker', 'cron'];
const BUILDERS = [
	'auto',
	'dockerfile',
	'nextjs',
	'vite',
	'static',
	'node',
	'bun',
	'go',
	'rust',
	'python',
	'php',
	'ruby'
];
const IMAGE_DIGEST = /^[^\s@]+@sha256:[0-9a-f]{64}$/;

/** A service definition as the API answers it. Seeded ones say their builder came from the file. */
function definitionView(project: MockProject, definition: Definition) {
	return {
		id: definition.id,
		project_id: project.id,
		name: definition.name,
		kind: definition.kind,
		root: definition.root ?? '.',
		config: {
			builder: definition.builder,
			port: null,
			...definition.config,
			disks: definition.config?.disks ?? {}
		},
		config_keys_from_file: definition.created_at ? [] : ['builder'],
		created_at: definition.created_at ?? project.created_at,
		updated_at: definition.updated_at ?? project.created_at
	};
}

/** Finds a definition by id in any project the caller may see. */
function definitionOf(ctx: Ctx, min: 'viewer' | 'developer' | 'admin') {
	for (const [projectId, state] of Object.entries(ctx.db.compute ?? {})) {
		const definition = state.services.find((s) => s.id === ctx.params.service);
		const project = ctx.db.projects.find((p) => p.id === projectId);
		if (definition && project) {
			requireRole(ctx, project.workspace_id, min);
			return { definition, state, project };
		}
	}
	return fail(404, 'not_found');
}

/** The checks shared by creating and changing a definition. */
function definitionRules(body: Record<string, unknown>): [string, boolean, string][] {
	const config = (body.config ?? {}) as Record<string, unknown>;
	const port = config.port;
	return [
		[
			'root',
			body.root === undefined || (typeof body.root === 'string' && body.root.length <= 256),
			'too_long'
		],
		[
			'config.builder',
			config.builder === undefined || BUILDERS.includes(config.builder as string),
			'invalid_format'
		],
		[
			'config.port',
			port === undefined ||
				port === null ||
				(Number.isInteger(port) && Number(port) >= 1 && Number(port) <= 65535),
			'invalid_format'
		],
		...diskRules(config.disks)
	];
}

export const computeRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/projects/:project/services',
		(ctx) => {
			const { project, state } = projectScope(ctx);
			return json(200, {
				data: state.services.map((d) => definitionView(project, d)),
				found: appsFound(state).filter((app) => state.services.every((d) => d.name !== app.name))
			});
		}
	],
	[
		'POST',
		'/v1/projects/:project/services',
		(ctx) => {
			const { project, state } = projectScope(ctx, 'developer');
			const name = str(ctx.body, 'name');
			const kind = str(ctx.body, 'kind');
			validate([
				['name', SERVICE_NAME.test(name), name ? 'invalid_format' : 'required'],
				['kind', KINDS.includes(kind), 'invalid_format'],
				...definitionRules(ctx.body)
			]);
			if (state.services.some((d) => d.name === name))
				fail(409, 'name_taken', [{ field: 'name', code: 'taken' }]);
			const config = { ...((ctx.body.config ?? {}) as Record<string, unknown>) };
			const builder = typeof config.builder === 'string' ? config.builder : 'auto';
			const definition: Definition = {
				id: uuid(),
				name,
				kind: kind as ServiceKind,
				builder,
				static: builder === 'static',
				root: typeof ctx.body.root === 'string' ? ctx.body.root : '.',
				config,
				created_at: now(),
				updated_at: now()
			};
			state.services.push(definition);
			return json(201, definitionView(project, definition));
		}
	],
	[
		'GET',
		'/v1/services/:service',
		(ctx) => {
			const { definition, project } = definitionOf(ctx, 'viewer');
			return json(200, definitionView(project, definition));
		}
	],
	[
		// Applies from the next deployment; what runs now is not touched.
		'PATCH',
		'/v1/services/:service',
		(ctx) => {
			const { definition, project } = definitionOf(ctx, 'developer');
			validate(definitionRules(ctx.body));
			if (typeof ctx.body.root === 'string') definition.root = ctx.body.root;
			const config = (ctx.body.config ?? {}) as Record<string, unknown>;
			definition.config = { ...definition.config, ...config };
			if (typeof config.builder === 'string') {
				definition.builder = config.builder;
				definition.static = config.builder === 'static';
			}
			// Keep "from the file" for seeded definitions: only the timestamp moves.
			definition.updated_at = now();
			return json(200, {
				...definitionView(project, definition),
				created_at: definition.created_at ?? project.created_at,
				config_keys_from_file: definition.created_at ? [] : ['builder']
			});
		}
	],
	[
		'DELETE',
		'/v1/services/:service',
		(ctx) => {
			const { definition, state } = definitionOf(ctx, 'admin');
			if (ctx.principal?.kind === 'token') fail(403, 'forbidden');
			if (str(ctx.body, 'confirm_name') !== definition.name) fail(422, 'confirmation_mismatch');
			// Refused while any environment still runs it, unless it is to stop everywhere.
			const runs = (r: { service_id: string }) => r.service_id === definition.id;
			if (ctx.body.everywhere !== true && state.runtimes.some(runs)) fail(409, 'conflict');
			state.runtimes = state.runtimes.filter((r) => !runs(r));
			state.services = state.services.filter((d) => d !== definition);
			return empty();
		}
	],
	[
		// From a commit of the linked repository (built here) or from images pushed elsewhere.
		// An upload is the CLI's way in: the mock does not take one.
		'POST',
		'/v1/environments/:environment/deployments',
		(ctx) => {
			const { env, project, state } = scope(ctx, 'developer');
			// A deployment starts a project: on Free, not a third one (checked when it is created).
			freeActiveLimit(ctx.db, project);
			const source = (ctx.body.source ?? {}) as Record<string, unknown>;
			const actor = actorOf(ctx.principal!);
			const rand = random(Date.now() % 100_000);
			let definitions: Definition[];
			let extra: Partial<Deployment>;
			if (source.type === 'git') {
				if (!state.repository) return fail(409, 'repository_not_linked');
				const sha = str(source, 'sha');
				// Neither a branch nor a commit: production's branch, whose name may not be known yet.
				const branch =
					str(source, 'branch').trim() || (sha ? '' : state.repository.production_branch);
				validate([
					['source.sha', !sha || /^[0-9a-f]{40}$/.test(sha), 'invalid_format'],
					['source.branch', (branch ?? '').length <= 255, 'too_long']
				]);
				const names = Array.isArray(ctx.body.apps) ? ctx.body.apps.map(String) : [];
				if (names.length > 0) {
					if (project.app) return fail(409, 'conflict');
					delete state.file;
				} else chooseFile(ctx, state, env);
				choose(state, names);
				const listed = state.file?.path;
				// A project without services gets the one that the builder finds in the repository.
				if (state.services.length === 0 && !listed) define(state, 'web', 'web', 'node');
				definitions = listed ? [] : state.services;
				// By its address nobody has looked at it before the builder does.
				const unseen = Boolean(state.repository.git);
				extra = {
					source: { type: 'git', ...(listed ? { compose_file: listed } : {}) },
					git: {
						repository: state.repository.repository,
						sha: sha || (unseen ? null : hex(rand, 40)),
						branch: branch || null,
						message: unseen ? null : (COMMITS[Math.floor(rand() * COMMITS.length)] ?? 'Update'),
						author: unseen ? null : actor.name,
						pull_request: null
					},
					builds: definitions.map((d) =>
						build(state, d, rand, {
							state: 'pending',
							location: 'platform',
							image: null,
							image_bytes: null,
							duration_ms: null,
							strategy: null
						})
					),
					started_at: now(),
					finished_at: null
				};
			} else if (source.type === 'images') {
				const images = (source.images ?? {}) as Record<string, unknown>;
				const names = Object.keys(images);
				validate([
					['source.images', names.length > 0, 'required'],
					['source.images', names.length <= 10, 'too_long'],
					...names.map((name): [string, boolean, string] => [
						`source.images.${name}`,
						state.services.some((d) => d.name === name) &&
							typeof images[name] === 'string' &&
							IMAGE_DIGEST.test(images[name]),
						'invalid_format'
					])
				]);
				definitions = state.services.filter((d) => names.includes(d.name));
				extra = {
					source: { type: 'images' },
					git: null,
					builds: definitions.map((d) =>
						build(state, d, rand, {
							image: images[d.name] as string,
							duration_ms: null,
							reused: false,
							strategy: null
						})
					),
					// Nothing to build: the clock starts where migrations would.
					started_at: new Date(Date.now() - 15 * SEC).toISOString(),
					finished_at: null
				};
			} else {
				return fail(422, 'validation_failed', [{ field: 'source.type', code: 'invalid_format' }]);
			}
			if (definitions.length === 0 && !extra.source?.compose_file)
				return fail(422, 'validation_failed', [{ field: 'source', code: 'required' }]);
			for (const definition of definitions) {
				const exists = state.runtimes.some(
					(r) => r.environment_id === env.id && r.service_id === definition.id
				);
				if (!exists) runtimeFor(state, env, definition);
			}
			const item = deploy(state, rand, {
				env,
				project,
				definitions,
				ago: 0,
				status: source.type === 'git' ? 'queued' : 'migrating',
				actor,
				extra
			});
			if (ctx.body.empty_disks === true) emptyDisks(state, env.id);
			// Disks that went with their server come back with it, from the newest backup.
			else if (disksLostIn(state, env.id))
				(state.holds ??= {})[item.id] = {
					until: Date.now() + (source.type === 'git' ? 18 * SEC : 4 * SEC),
					...(state.saving?.saves?.rows.some((one) => !one.fails)
						? {}
						: {
								fails: {
									message: 'restore_failed',
									detail:
										'no_backup: there is no backup of web/data. Deploy with `empty_disks` to begin with empty ones'
								}
							})
				};
			return json(201, item);
		}
	],
	[
		'GET',
		'/v1/environments/:environment/services',
		(ctx) => {
			const { env, project, state } = scope(ctx);
			loseImages(state, env.id);
			return json(200, {
				data: [state, ...addedTo(ctx.db, env.id)]
					.flatMap((one) => one.runtimes)
					.filter((r) => r.environment_id === env.id)
					.map((r) => withSize(ctx.db, project.workspace_id, r))
			});
		}
	],
	[
		'GET',
		'/v1/environments/:environment/services/:service',
		(ctx) => {
			const { project, runtime } = runtimeOf(ctx, 'viewer');
			return json(200, withSize(ctx.db, project.workspace_id, runtime));
		}
	],
	[
		// Stops the service in this environment; its definition and its deployments stay.
		'DELETE',
		'/v1/environments/:environment/services/:service',
		(ctx) => {
			const { state, runtime } = runtimeOf(ctx, 'admin');
			state.runtimes = state.runtimes.filter((r) => r !== runtime);
			state.domains = state.domains.filter(
				(d) => !(d.environment_id === runtime.environment_id && d.service_id === runtime.service_id)
			);
			return empty();
		}
	],
	[
		'PATCH',
		'/v1/environments/:environment/services/:service',
		(ctx) => {
			const { env, project, runtime } = runtimeOf(ctx, env_min(ctx));
			const { replicas, sleep_after_s: sleep, resources } = ctx.body;
			// With platform billing a service runs on a compute size, not on numbers of its own.
			const sized = isCloud(ctx.db) && runtime.runtime !== 'static';
			if (sized ? resources !== undefined : ctx.body.size !== undefined) fail(422, 'not_supported');
			// What an app's service may take stands in its compose file.
			if (resources !== undefined && runtime.resources.memory_max_bytes !== undefined)
				fail(422, 'not_supported');
			const free = runtime.tier === 'free';
			validate([
				[
					'replicas',
					replicas === undefined ||
						(Number.isInteger(replicas) &&
							Number(replicas) >= 0 &&
							Number(replicas) <= (runtime.max_replicas ?? 10)),
					'out_of_range'
				],
				[
					'sleep_after_s',
					sleep === undefined ||
						sleep === null ||
						(Number.isInteger(sleep) && Number(sleep) >= 60 && Number(sleep) <= 86_400),
					'invalid_format'
				]
			]);
			const asked = (resources ?? {}) as { cpu_millis?: unknown; memory_bytes?: unknown };
			// A self-hosted server has no plan limits (self-host.md "No plans, no plan limits"): up to
			// 10 instances and 8 GiB, never sleeping if asked, as far as a server has room.
			const selfHosted = !isCloud(ctx.db) && !ctx.db.hosted;
			if (selfHosted) {
				const memory =
					asked.memory_bytes === undefined
						? runtime.resources.memory_bytes
						: Number(asked.memory_bytes);
				validate([
					[
						'resources.memory_bytes',
						Number.isInteger(memory) && memory >= 32 * 1024 ** 2 && memory <= 8 * 1024 ** 3,
						'out_of_range'
					]
				]);
				const count = typeof replicas === 'number' ? replicas : runtime.replicas;
				const more = memory * count - runtime.resources.memory_bytes * runtime.replicas;
				const nodes = ctx.db.nodes.filter((n) => n.pool === 'compute' && n.status === 'ready');
				const room = nodes.some((n) => fitsOn(ctx.db, n, 0, more));
				// As the backend answers (r, s wanted; r0, s0 today's): r of s0 fit → the size, for r;
				// else r0 of s fit → the number; else the size, for r0. Never below today's value.
				const free = Math.max(0, ...nodes.map((n) => freeMemoryOn(ctx.db, n)));
				const r0 = runtime.replicas;
				const s0 = runtime.resources.memory_bytes;
				const roomBytes = free + s0 * r0;
				const mib = 2 ** 20;
				const sizeFor = (n: number) =>
					Math.max(s0, Math.min(8 * 1024 ** 3, Math.floor(roomBytes / Math.max(1, n) / mib) * mib));
				if (more > 0 && !room) {
					if (count * s0 <= roomBytes)
						noRoom('resources.memory_bytes', more, sizeFor(count), 'service');
					if (r0 * memory <= roomBytes)
						noRoom(
							'replicas',
							more,
							Math.max(r0, Math.min(10, Math.floor(roomBytes / memory))),
							'service'
						);
					noRoom('resources.memory_bytes', more, sizeFor(r0), 'service');
				}
			}
			// What the tier does not allow is its own problem, with the most it does allow.
			const cap = selfHosted
				? { replicas: 10, cpu_millis: Infinity, memory_bytes: Infinity }
				: free
					? FREE_TIER
					: PAID_TIER;
			const over: { field: string; code: string; limit: number | null }[] = [];
			if (Number(replicas) > cap.replicas)
				over.push({ field: 'replicas', code: 'tier_limit', limit: cap.replicas });
			if (Number(asked.cpu_millis) > cap.cpu_millis)
				over.push({ field: 'resources.cpu_millis', code: 'tier_limit', limit: cap.cpu_millis });
			if (Number(asked.memory_bytes) > cap.memory_bytes)
				over.push({ field: 'resources.memory_bytes', code: 'tier_limit', limit: cap.memory_bytes });
			if (free && !selfHosted && sleep === null)
				over.push({ field: 'sleep_after_s', code: 'tier_limit', limit: null });
			if (over.length > 0) fail(422, 'tier_limit_exceeded', over);
			if (typeof replicas === 'number') {
				runtime.replicas = replicas;
				if (replicas === 0) {
					runtime.status = 'stopped';
					runtime.instances = [];
				} else if (runtime.deployment_id && runtime.kind !== 'cron') {
					const used = Math.round(runtime.resources.memory_bytes * 0.45);
					runtime.instances = Array.from(
						{ length: replicas },
						(_, i) =>
							runtime.instances[i] ?? {
								...instance(runtime.deployment_id!, used, 0),
								state: 'starting',
								healthy: null
							}
					);
					runtime.status = runtime.instances.some((one) => one.state !== 'running')
						? 'starting'
						: 'running';
				}
			}
			if (sleep === null || typeof sleep === 'number') runtime.sleep_after_s = sleep;
			if (sized && ctx.body.size !== undefined)
				chooseSize(ctx.db, project.workspace_id, project.id, runtime, ctx.body.size);
			if (resources && typeof resources === 'object') {
				const next = resources as { cpu_millis?: unknown; memory_bytes?: unknown };
				if (typeof next.cpu_millis === 'number') runtime.resources.cpu_millis = next.cpu_millis;
				if (typeof next.memory_bytes === 'number')
					runtime.resources.memory_bytes = next.memory_bytes;
			}
			if (typeof ctx.body.public === 'boolean' && runtime.kind === 'api') {
				runtime.public = ctx.body.public;
				const state = computeOf(ctx.db, environmentById(ctx, env.id).project);
				runtime.url = runtime.public
					? `https://${hostname(state, env, runtime.service_name)}`
					: null;
			}
			return json(200, withSize(ctx.db, project.workspace_id, runtime));
		}
	],
	[
		'GET',
		'/v1/environments/:environment/services/:service/runs',
		(ctx) => {
			const { env, state, runtime } = runtimeOf(ctx, 'viewer');
			return json(200, { data: state.runs[`${env.id}/${runtime.service_id}`] ?? [] });
		}
	],
	[
		'POST',
		'/v1/environments/:environment/services/:service/runs',
		(ctx) => {
			const { env, state, runtime } = runtimeOf(ctx, 'developer');
			if (runtime.kind !== 'cron' || !runtime.deployment_id) fail(409, 'conflict');
			const runs = (state.runs[`${env.id}/${runtime.service_id}`] ??= []);
			if (runs[0]?.state === 'running') fail(409, 'conflict');
			const run: CronRun = {
				scheduled_for: now(),
				started_at: now(),
				finished_at: null,
				state: 'running',
				exit_code: null,
				trigger: 'manual'
			};
			runs.unshift(run);
			runs.length = Math.min(runs.length, 100);
			runtime.last_run = run;
			return empty();
		}
	],
	[
		'POST',
		'/v1/environments/:environment/restart',
		(ctx) => {
			const { env, state } = scope(ctx, 'developer');
			const only = Array.isArray(ctx.body.service_ids) ? (ctx.body.service_ids as unknown[]) : null;
			// Without a choice it is the project's own code that restarts, and nothing added to it.
			const all = only
				? [state, ...addedTo(ctx.db, env.id)].flatMap((one) => one.runtimes)
				: state.runtimes;
			if (ctx.body.empty_disks === true) emptyDisks(state, env.id);
			for (const runtime of all) {
				if (runtime.environment_id !== env.id || !runtime.deployment_id) continue;
				if (only && !only.includes(runtime.service_id)) continue;
				runtime.config_stale = false;
				if (runtime.kind === 'cron' || runtime.replicas === 0 || runtime.ended) continue;
				if (runtime.status_message === 'disk_lost') {
					if (ctx.body.empty_disks !== true) continue;
					runtime.status_message = null;
				}
				const used = Math.round(runtime.resources.memory_bytes * 0.3);
				runtime.status = 'starting';
				runtime.instances = Array.from({ length: runtime.replicas }, () => ({
					...instance(runtime.deployment_id!, used, 0),
					state: 'starting' as const,
					healthy: null
				}));
			}
			return empty();
		}
	],
	[
		// An app has those of its compose file: `GET /v1/projects/{id}/app`.
		'GET',
		'/v1/environments/:environment/disks',
		(ctx) => {
			const { env, project, state } = scope(ctx);
			if (ctx.db.apps?.[project.id]) return fail(404, 'not_found');
			return json(200, { data: disksView(state, env.id, env.kind === 'production') });
		}
	],
	[
		'DELETE',
		'/v1/environments/:environment/disks/:disk',
		(ctx) => {
			const { env, project, state } = scope(ctx, 'admin');
			requireAccount(ctx);
			const disk = state.disks?.find(
				(one) => one.id === ctx.params.disk && one.environment_id === env.id
			);
			if (!disk) return fail(404, 'not_found');
			if (str(ctx.body, 'confirm_name') !== disk.name) return fail(422, 'confirmation_mismatch');
			const [service, name = ''] = disk.name.split('/');
			const named = state.services.find((one) => one.name === service)?.config?.disks;
			if (disk.in_use || Object.keys(named ?? {}).includes(name)) return fail(409, 'volume_in_use');
			state.disks = state.disks?.filter((one) => one !== disk);
			audit(
				ctx,
				project.workspace_id,
				'disk.deleted',
				{ type: 'disk', id: disk.id, name: disk.name },
				{ project_id: project.id, metadata: { environment_id: env.id } }
			);
			return empty();
		}
	],
	[
		// compute.md "Plan limits": a paused service keeps its settings; visits do not wake it.
		'POST',
		'/v1/environments/:environment/services/:service/pause',
		(ctx) => {
			const { runtime } = runtimeOf(ctx, 'developer');
			if (!runtime.deployment_id) return fail(409, 'conflict');
			Object.assign(runtime, {
				status: 'paused',
				status_message: null,
				instances: [],
				pause_at: null,
				paused_at: now()
			});
			return json(200, runtime);
		}
	],
	[
		'POST',
		'/v1/environments/:environment/services/:service/resume',
		(ctx) => {
			const { project, runtime } = runtimeOf(ctx, 'developer');
			if (runtime.status === 'paused') {
				freeActiveLimit(ctx.db, project);
				const used = Math.round(runtime.resources.memory_bytes * 0.3);
				const cron = runtime.kind === 'cron';
				runtime.status = cron ? 'scheduled' : 'starting';
				runtime.instances = cron
					? []
					: Array.from({ length: Math.max(1, runtime.replicas) }, () => ({
							...instance(runtime.deployment_id!, used, 0),
							state: 'starting' as const,
							healthy: null
						}));
			}
			// Resuming also ends a notice that the service is about to be paused.
			Object.assign(runtime, { pause_at: null, paused_at: null });
			return json(200, runtime);
		}
	],
	[
		'GET',
		'/v1/environments/:environment/deployments',
		(ctx) => {
			const { env, state } = scope(ctx);
			const status = ctx.url.searchParams.get('status');
			const addon = ctx.url.searchParams.get('addon_id');
			const of = addon ? ctx.db.compute?.[addon] : state;
			return json(
				200,
				paginate(
					ctx,
					(of?.deployments ?? []).filter(
						(d) => d.environment_id === env.id && (!status || d.status === status)
					)
				)
			);
		}
	],
	[
		'GET',
		'/v1/deployments/:deployment',
		(ctx) =>
			json(200, owning(ctx, (s) => s.deployments, ctx.params.deployment ?? '', 'viewer').item)
	],
	[
		'GET',
		'/v1/deployments/:deployment/logs',
		(ctx) => {
			const id = ctx.params.deployment ?? '';
			const { item, state } = owning(ctx, (s) => s.deployments, id, 'developer');
			const lines = buildLogs(item, state.repository);
			if (ctx.url.searchParams.get('direction') === 'backward') lines.reverse();
			return logPage(ctx, lines);
		}
	],
	[
		'POST',
		'/v1/deployments/:deployment/cancel',
		(ctx) => {
			const { item } = owning(ctx, (s) => s.deployments, ctx.params.deployment ?? '', 'developer');
			if (
				!item.awaited_images &&
				!['awaiting_upload', 'queued', 'building', 'planned', 'awaiting_approval'].includes(
					item.status
				)
			)
				fail(
					409,
					item.status === 'migrating' || item.status === 'releasing'
						? 'deployment_in_progress'
						: 'conflict'
				);
			item.status = 'canceled';
			item.awaited_images = null;
			item.finished_at = now();
			for (const entry of item.builds) if (entry.state !== 'succeeded') entry.state = 'skipped';
			return json(200, item);
		}
	],
	[
		'POST',
		'/v1/deployments/:deployment/promote',
		(ctx) => {
			const { item, state, project } = owning(
				ctx,
				(s) => s.deployments,
				ctx.params.deployment ?? '',
				'developer'
			);
			const target = ctx.db.environments.find(
				(e) =>
					e.project_id === project.id &&
					(typeof ctx.body.environment_id === 'string'
						? e.id === ctx.body.environment_id
						: e.kind === 'production')
			);
			if (!target || item.status !== 'ready' || target.id === item.environment_id)
				return fail(409, 'deployment_not_promotable');
			for (const entry of item.builds) {
				const definition = state.services.find((s) => s.id === entry.service_id);
				const exists = state.runtimes.some(
					(r) => r.environment_id === target.id && r.service_id === entry.service_id
				);
				if (definition && !exists) runtimeFor(state, target, definition);
			}
			return json(201, redeploy(ctx, state, item, target, 'promote'));
		}
	],
	[
		'POST',
		'/v1/environments/:environment/rollback',
		(ctx) => {
			const { env, state } = scope(ctx, 'developer');
			const running = new Set(
				state.runtimes.filter((r) => r.environment_id === env.id).map((r) => r.deployment_id)
			);
			const wanted = typeof ctx.body.deployment_id === 'string' ? ctx.body.deployment_id : null;
			const target = state.deployments.find(
				(d) =>
					d.environment_id === env.id &&
					d.status === 'ready' &&
					(wanted ? d.id === wanted : !running.has(d.id))
			);
			if (!target) return fail(409, 'no_rollback_target');
			return json(201, redeploy(ctx, state, target, env, 'rollback'));
		}
	],
	[
		'GET',
		'/v1/environments/:environment/logs',
		(ctx) => {
			const { env, state } = scope(ctx, 'developer');
			const query = ctx.url.searchParams;
			const until = Date.parse(query.get('until') ?? '') || Date.now();
			const since = Date.parse(query.get('since') ?? '') || until - HOUR;
			const needle = (query.get('q') ?? '').toLowerCase();
			const service = query.get('service_id');
			const stream = query.get('stream');
			const all = [state, ...addedTo(ctx.db, env.id)].flatMap((one) => one.runtimes);
			const lines = runtimeLogs(all, env.id, since, until).filter(
				(line) =>
					(!service || line.service_id === service) &&
					(!stream || line.stream === stream) &&
					(!needle || line.line.toLowerCase().includes(needle))
			);
			return logPage(ctx, lines);
		}
	],
	[
		'PATCH',
		'/v1/admin/environments/:environment/services/:service',
		(ctx) => {
			requireOperator(ctx);
			const { env, state } = scope(ctx);
			const runtime = state.runtimes.find(
				(r) => r.environment_id === env.id && r.service_id === ctx.params.service
			);
			if (!runtime) return fail(404, 'not_found');
			const { tier } = ctx.body;
			validate([
				['tier', tier === undefined || tier === 'free' || tier === 'paid', 'invalid_option']
			]);
			if (tier === 'free' || tier === 'paid') {
				runtime.tier = tier;
				if (tier === 'free') {
					// Back inside what the free tier allows.
					runtime.replicas = Math.min(runtime.replicas, FREE_TIER.replicas);
					runtime.resources = {
						cpu_millis: Math.min(runtime.resources.cpu_millis, FREE_TIER.cpu_millis),
						memory_bytes: Math.min(runtime.resources.memory_bytes, FREE_TIER.memory_bytes)
					};
					runtime.sleep_after_s ??= 1800;
				}
			}
			return json(200, runtime);
		}
	],
	[
		'GET',
		'/v1/environments/:environment/logs/stream',
		(ctx) => {
			const { env, state } = scope(ctx, 'developer');
			const service = ctx.url.searchParams.get('service_id');
			const all = [state, ...addedTo(ctx.db, env.id)].flatMap((one) => one.runtimes);
			const runtimes = all.filter(
				(r) =>
					r.environment_id === env.id &&
					r.deployment_id &&
					r.kind !== 'cron' &&
					(!service || r.service_id === service)
			);
			const encoder = new TextEncoder();
			let timer: ReturnType<typeof setInterval> | undefined;
			let count = 0;
			// A line every 400 ms, an error now and then, until the page stops listening.
			const body = new ReadableStream<Uint8Array>({
				start(controller) {
					const stop = () => {
						clearInterval(timer);
						try {
							controller.close();
						} catch {
							// Already closed.
						}
					};
					ctx.req.signal.addEventListener('abort', stop);
					controller.enqueue(encoder.encode('event: ping\ndata: {}\n\n'));
					if (runtimes.length === 0) return;
					timer = setInterval(() => {
						count += 1;
						const runtime = runtimes[count % runtimes.length];
						const [stream, text] = RUNTIME_LINES[(count * 5) % RUNTIME_LINES.length];
						const line: LogLine = {
							ts: new Date().toISOString(),
							stream,
							service_id: runtime.service_id,
							service_name: runtime.service_name,
							instance_id: runtime.instances[0]?.id ?? null,
							line: text
						};
						controller.enqueue(encoder.encode(`event: line\ndata: ${JSON.stringify(line)}\n\n`));
					}, 400);
				},
				cancel() {
					clearInterval(timer);
				}
			});
			return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
		}
	],
	[
		'GET',
		'/v1/environments/:environment/domains',
		(ctx) => {
			const { env, state } = scope(ctx);
			return json(200, { data: state.domains.filter((d) => d.environment_id === env.id) });
		}
	],
	[
		'POST',
		'/v1/environments/:environment/domains',
		(ctx) => {
			const { env, state } = scope(ctx, 'admin');
			const name = str(ctx.body, 'hostname').trim().toLowerCase();
			const definition = state.services.find((s) => s.id === str(ctx.body, 'service_id'));
			const runs = state.runtimes.some(
				(r) => r.environment_id === env.id && r.service_id === definition?.id && r.url
			);
			validate([
				['hostname', name.length > 0, 'required'],
				['hostname', !name || HOSTNAME.test(name), 'invalid_format'],
				['hostname', !name.endsWith(`.${hosts.apps}`), 'invalid_format'],
				['service_id', Boolean(definition && runs), 'invalid_format']
			]);
			const taken = Object.values(ctx.db.compute ?? {}).some((other) =>
				other.domains.some((d) => d.hostname === name)
			);
			if (taken) fail(409, 'domain_taken', [{ field: 'hostname', code: 'taken' }]);
			const domain = customDomain(state, env, definition!, name, 'pending_verification', 0);
			state.domains.push(domain);
			return json(201, domain);
		}
	],
	[
		'GET',
		'/v1/domains/:domain',
		(ctx) => json(200, owning(ctx, (s) => s.domains, ctx.params.domain ?? '', 'viewer').item)
	],
	[
		'POST',
		'/v1/domains/:domain/verify',
		(ctx) => {
			const { item } = owning(ctx, (s) => s.domains, ctx.params.domain ?? '', 'developer');
			const refused =
				item.status_message === 'acme_failed' || item.status_message === 'caa_forbids';
			const since = item.checked_at ? (Date.now() - Date.parse(item.checked_at)) / 1000 : Infinity;
			if (item.status === 'failed' && refused && since < REISSUE_EVERY_S)
				throw new Problem(429, 'rate_limited', undefined, undefined, {
					'retry-after': String(Math.ceil(REISSUE_EVERY_S - since))
				});
			// The mock pretends one more record was found on every check.
			const missing = item.dns_records.find((record) => !record.found);
			if (missing) missing.found = true;
			item.checked_at = now();
			if (item.kind === 'custom' && item.status !== 'active') {
				item.status = item.dns_records.every((record) => record.found)
					? 'issuing'
					: item.dns_records.some((record) => record.purpose === 'ownership' && record.found)
						? 'pending_dns'
						: 'pending_verification';
				item.status_message = null;
			}
			return json(200, item);
		}
	],
	[
		'DELETE',
		'/v1/domains/:domain',
		(ctx) => {
			const { item, state } = owning(ctx, (s) => s.domains, ctx.params.domain ?? '', 'admin');
			if (item.kind === 'default') fail(409, 'conflict');
			state.domains = state.domains.filter((d) => d.id !== item.id);
			return empty();
		}
	],
	// ------------------------------------------------- deploy settings and the GitHub repository
	[
		'GET',
		'/v1/projects/:project/deploy-settings',
		(ctx) => json(200, deploySettings(projectScope(ctx).state))
	],
	[
		'PATCH',
		'/v1/projects/:project/deploy-settings',
		(ctx) => {
			const { project, state } = projectScope(ctx, 'admin');
			const current = deploySettings(state);
			const {
				production_deploys: mode,
				preview_variables_from: from,
				preview_ttl_days: ttl,
				sandboxes: use
			} = ctx.body;
			const environments = ctx.db.environments.filter((e) => e.project_id === project.id);
			validate([
				[
					'production_deploys',
					mode === undefined || mode === 'auto' || mode === 'approval',
					'invalid_format'
				],
				[
					'preview_variables_from',
					from === undefined || from === null || environments.some((e) => e.id === from),
					'invalid_format'
				],
				[
					'preview_ttl_days',
					ttl === undefined || (Number.isInteger(ttl) && Number(ttl) >= 1 && Number(ttl) <= 90),
					'invalid_format'
				],
				[
					'sandboxes',
					use === undefined || use === 'off' || use === 'people' || use === 'people_and_app',
					'invalid_format'
				]
			]);
			state.deploySettings = {
				production_deploys: mode === undefined ? current.production_deploys : (mode as 'auto'),
				preview_variables_from:
					from === undefined ? current.preview_variables_from : (from as string | null),
				preview_ttl_days: ttl === undefined ? current.preview_ttl_days : Number(ttl),
				sandboxes: use === undefined ? current.sandboxes : (use as 'off')
			};
			if (use !== undefined) endSandboxes(ctx.db, project.id, use as 'off');
			return json(200, deploySettings(state));
		}
	],
	[
		'GET',
		'/v1/projects/:project/repository',
		(ctx) => {
			const { state } = projectScope(ctx);
			return state.repository ? json(200, state.repository) : fail(404, 'not_found');
		}
	],
	[
		'PUT',
		'/v1/projects/:project/repository',
		(ctx) => {
			const { project, state } = projectScope(ctx, 'admin');
			if (ctx.body.provider === 'git') {
				const { link, webhook_secret } = linkByAddress(ctx, project, state.repository);
				state.repository = link;
				return json(200, { ...link, webhook_secret });
			}
			const github = githubOf(ctx.db, project.workspace_id);
			const installationId = Number(ctx.body.installation_id);
			const name = str(ctx.body, 'repository');
			const repository = github.repositories[installationId]?.find((r) => r.full_name === name);
			const previews = ctx.body.previews ?? 'pull_requests';
			validate([
				[
					'installation_id',
					github.installations.some((i) => i.installation_id === installationId),
					'invalid_format'
				],
				['repository', /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(name), 'invalid_format'],
				[
					'previews',
					previews === 'pull_requests' || previews === 'all_branches' || previews === 'off',
					'invalid_format'
				]
			]);
			// The installation cannot see it (not granted, or it does not exist).
			if (!repository) fail(422, 'validation_failed', [{ field: 'repository', code: 'not_found' }]);
			const branch = str(ctx.body, 'production_branch').trim();
			const same = state.repository?.repository === name;
			state.repository = {
				provider: 'github',
				installation_id: installationId,
				repository: name,
				production_branch: branch || repository!.default_branch,
				previews: previews as RepositoryLink['previews'],
				linked_by: same && state.repository ? state.repository.linked_by : actorOf(ctx.principal!),
				linked_at: same && state.repository ? state.repository.linked_at : now()
			};
			return json(200, state.repository);
		}
	],
	[
		'DELETE',
		'/v1/projects/:project/repository',
		(ctx) => {
			const { state } = projectScope(ctx, 'admin');
			delete state.repository;
			return empty();
		}
	],
	[
		'GET',
		'/v1/projects/:project/registry-credentials',
		(ctx) => json(200, { data: projectScope(ctx).state.registries ?? [] })
	],
	[
		'PUT',
		'/v1/projects/:project/registry-credentials/:host',
		(ctx) => {
			const { state } = projectScope(ctx, 'admin');
			const host = ctx.params.host ?? '';
			const username = str(ctx.body, 'username').trim();
			const password = str(ctx.body, 'password');
			validate([
				['username', username.length > 0, 'required'],
				['username', username.length <= 256, 'too_long'],
				['password', password.length > 0, 'required'],
				['password', password.length <= 8192, 'too_long']
			]);
			const list = (state.registries ??= []);
			const existing = list.find((r) => r.host === host);
			if (existing) Object.assign(existing, { username, updated_at: now() });
			else list.push({ host, username, updated_at: now() });
			list.sort((a, b) => a.host.localeCompare(b.host));
			return empty();
		}
	],
	[
		'DELETE',
		'/v1/projects/:project/registry-credentials/:host',
		(ctx) => {
			const { state } = projectScope(ctx, 'admin');
			const host = ctx.params.host ?? '';
			state.registries = (state.registries ?? []).filter((r) => r.host !== host);
			return empty();
		}
	],
	[
		'GET',
		'/v1/admin/github/app',
		(ctx) => {
			requireOperator(ctx);
			return ctx.db.github_app ? json(200, ctx.db.github_app) : fail(404, 'not_found');
		}
	],
	[
		'POST',
		'/v1/admin/github/app',
		(ctx) => {
			requireOperator(ctx);
			if (ctx.db.github_app) fail(409, 'conflict');
			validate([['code', str(ctx.body, 'code') !== '', 'required']]);
			if (str(ctx.body, 'state') !== APP_STATE || str(ctx.body, 'code') !== APP_CODE)
				fail(422, 'github_state_invalid');
			ctx.db.github_app = {
				app_id: 1_204_771,
				slug: 'oxarium-acme',
				html_url: 'https://github.com/apps/oxarium-acme',
				registered_at: now()
			};
			return json(200, ctx.db.github_app);
		}
	],
	[
		'DELETE',
		'/v1/admin/github/app',
		(ctx) => {
			requireOperator(ctx);
			const app = ctx.db.github_app;
			if (!app) return fail(404, 'not_found');
			if (str(ctx.body, 'confirm_name') !== app.slug) fail(422, 'confirmation_mismatch');
			ctx.db.github_app = null;
			return empty();
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/github/installations',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace ?? '');
			if (!ctx.db.github_app) fail(409, 'github_not_configured');
			// The mocked GitHub sends the person straight back, as the real one does after installing.
			const back = new URLSearchParams({
				installation_id: String(NEW_INSTALLATION),
				setup_action: 'install',
				state: INSTALL_STATE + ws.id
			});
			return json(200, {
				data: githubOf(ctx.db, ws.id).installations,
				install_url: `${location.origin}/github/setup?${back.toString()}`
			});
		}
	],
	[
		// Unlinks the installation from the workspace; projects that deploy from it lose their link.
		'DELETE',
		'/v1/workspaces/:workspace/github/installations/:installation',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace ?? '');
			requireRole(ctx, ws.id, 'admin');
			const github = githubOf(ctx.db, ws.id);
			const id = Number(ctx.params.installation);
			if (!github.installations.some((i) => i.installation_id === id))
				return fail(404, 'not_found');
			github.installations = github.installations.filter((i) => i.installation_id !== id);
			delete github.repositories[id];
			for (const project of ctx.db.projects.filter((p) => p.workspace_id === ws.id)) {
				const state = computeOf(ctx.db, project);
				if (state.repository?.installation_id === id) delete state.repository;
			}
			return empty();
		}
	],
	[
		'POST',
		'/v1/github/installations',
		(ctx) => {
			// The workspace comes from the state the install link carried, not from the browser.
			const state = str(ctx.body, 'state');
			const installationId = Number(ctx.body.installation_id);
			validate([
				['installation_id', Number.isInteger(installationId) && installationId > 0, 'required']
			]);
			const issuedFor = ctx.db.workspaces.find((w) => INSTALL_STATE + w.id === state);
			if (!issuedFor) return fail(422, 'github_state_invalid');
			const ws = workspaceById(ctx, issuedFor.id);
			requireRole(ctx, ws.id, 'admin');
			const github = githubOf(ctx.db, ws.id);
			const existing = github.installations.find((i) => i.installation_id === installationId);
			if (existing) return json(201, existing);
			const created: GithubInstallation = {
				installation_id: installationId,
				workspace_id: ws.id,
				account_login: 'rani-wijaya',
				account_type: 'User',
				repository_selection: 'all',
				suspended: false,
				linked_at: now()
			};
			github.installations.push(created);
			github.repositories[installationId] = [
				{ full_name: `${created.account_login}/landing`, private: false, default_branch: 'main' },
				{ full_name: `${created.account_login}/dotfiles`, private: true, default_branch: 'master' }
			];
			return json(201, created);
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/github/installations/:installation/repositories',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace ?? '');
			const github = githubOf(ctx.db, ws.id);
			const list = github.repositories[Number(ctx.params.installation)];
			if (!list) fail(404, 'not_found');
			const q = (ctx.url.searchParams.get('q') ?? '').trim().toLowerCase();
			return json(
				200,
				paginate(
					ctx,
					(list ?? []).filter((r) => !q || r.full_name.toLowerCase().includes(q))
				)
			);
		}
	]
];

function projectScope(ctx: Ctx, min: 'viewer' | 'developer' | 'admin' = 'viewer') {
	const project = projectById(ctx, ctx.params.project ?? '');
	requireRole(ctx, project.workspace_id, min);
	return { project, state: computeOf(ctx.db, project) };
}

function deploySettings(state: MockCompute): DeploySettings {
	return {
		production_deploys: 'auto',
		preview_variables_from: null,
		preview_ttl_days: 7,
		sandboxes: 'people',
		...state.deploySettings,
		preview_limit: PREVIEW_LIMIT
	};
}

function githubOf(db: MockDb, workspaceId: string): MockGithub {
	db.github ??= {};
	return (db.github[workspaceId] ??= { installations: [], repositories: {} });
}

/** Changing what production runs is for admins; previews are open to developers. */
function env_min(ctx: Ctx): 'developer' | 'admin' {
	const { env } = environmentById(ctx, ctx.params.environment ?? '');
	return env.kind === 'production' ? 'admin' : 'developer';
}
