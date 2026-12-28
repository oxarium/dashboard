// Sandboxes (contract sandboxes.md), simulated: one starts within two seconds, lives until its time
// is over, and stays in the list for seven days after it. Its terminal is in ./terminal.
//
// Switch: sessionStorage['oxarium-mock-sandboxes'] = '0' is a server from before them, or the reason
// why there are none (`Meta.cannot_sandbox`): 'too_small', 'no_sandbox', …
import type { CannotSandbox } from '#lib/api/types.js';
import { hasRole } from '#lib/api/types.js';
import type { Sandbox, SandboxEnd, SandboxPort } from '#lib/features/sandboxes/api.js';
import type { SandboxUse } from '#lib/features/compute/deploys-api.js';
import { computeOf } from './compute';
import {
	actorOf,
	audit,
	DAY,
	empty,
	environmentById,
	fail,
	json,
	paginate,
	Problem,
	requireRole,
	requireScope,
	roleIn,
	str,
	validate,
	type Ctx,
	type Handler
} from './context';
import { randomToken, uuid, type MockDb, type MockEnvironment } from './db';

export type MockSandbox = Sandbox & {
	/** When it runs (ms), and for how long from then on. */
	ready: number;
	timeout_s: number;
	ports: (SandboxPort & { as_localhost: boolean })[];
};

const REASONS: readonly CannotSandbox[] = [
	'agent_too_old',
	'too_small',
	'no_sandbox',
	'no_connection_limit',
	'no_server',
	'not_set_up'
];
const wished = () =>
	typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('oxarium-mock-sandboxes');
/** null: there are some, or the server is one that does not know them. */
export const cannotSandbox = (db: MockDb): CannotSandbox | null =>
	REASONS.find((one) => one === wished()) ?? (db.sandboxes_mb === 0 ? 'switched_off' : null);
export const sandboxesOn = (db: MockDb) => wished() !== '0' && cannotSandbox(db) === null;
/** A server that knows them says why it has none. */
export const sandboxMeta = (db: MockDb) =>
	wished() === '0' ? {} : { cannot_sandbox: cannotSandbox(db) };

/** What all of them have together while nobody has said how much: a quarter of 8 GiB. */
const AUTOMATIC_MB = 2048;
const allOf = (db: MockDb) => db.sandboxes_mb ?? AUTOMATIC_MB;
const LONGEST_S = 24 * 3600;
/** What the server starts when nobody names an image (contract sandboxes.md, "The image"). */
export const SANDBOX_IMAGE = 'ghcr.io/oxarium/sandbox:0.4.0';

const living = (db: MockDb) => (db.sandboxes ?? []).filter((one) => one.state !== 'ended');
const projectOf = (db: MockDb, environmentId: string) =>
	db.environments.find((env) => env.id === environmentId)?.project_id;

function over(one: MockSandbox, end: SandboxEnd, at = Date.now()): void {
	Object.assign(one, { state: 'ended', end, ended_at: new Date(at).toISOString() });
}

/** Time goes on: what starts runs, what has had its time ends, what is a week old is forgotten. */
export function tickSandboxes(db: MockDb): void {
	const at = Date.now();
	for (const one of db.sandboxes ?? []) {
		if (one.state === 'starting' && at >= one.ready) {
			one.state = 'running';
			one.started_at = new Date(one.ready).toISOString();
			one.ends_at = new Date(one.ready + one.timeout_s * 1000).toISOString();
		}
		if (one.state === 'running' && at >= Date.parse(one.ends_at!))
			over(one, 'time_over', Date.parse(one.ends_at!));
	}
	if (db.sandboxes)
		db.sandboxes = db.sandboxes.filter(
			(one) => !one.ended_at || at - Date.parse(one.ended_at) < 7 * DAY
		);
}

/** What is no longer allowed ends at once: all of a project's, or those of its own code. */
export function endSandboxes(db: MockDb, projectId: string, use: SandboxUse): void {
	for (const one of living(db)) {
		if (projectOf(db, one.environment_id) !== projectId) continue;
		if (use === 'off' || (use === 'people' && one.created_by.type === 'app'))
			over(one, 'switched_off');
	}
}

const view = ({ ready: _r, timeout_s: _t, ports: _p, ...one }: MockSandbox): Sandbox => {
	void [_r, _t, _p];
	return one;
};

/** One, for whoever may see it; `into`: for whoever may go in as well. */
function found(ctx: Ctx, into = false) {
	const one = ctx.db.sandboxes?.find((each) => each.id === ctx.params.sandbox);
	if (!one) return fail(404, 'not_found');
	const { env, project } = environmentById(ctx, one.environment_id);
	requireScope(ctx, 'sandboxes:run', project.id);
	const maker = actorOf(ctx.principal!);
	const own = one.created_by.id === maker.id;
	if (ctx.principal!.kind === 'token' && !own) return fail(404, 'not_found');
	if (into && !own) {
		const least = env.kind === 'production' ? 'admin' : 'developer';
		if (!hasRole(roleIn(ctx, project.workspace_id), least)) return fail(403, 'forbidden');
	}
	return { one, env, project };
}

function alive(one: MockSandbox): void {
	if (one.state === 'ended') fail(409, 'sandbox_ended');
	if (one.state === 'starting') fail(409, 'sandbox_starting');
}

/** It is written down where it belongs: in its project's history. */
function noted(ctx: Ctx, one: MockSandbox, action: string, metadata: Record<string, unknown>) {
	const { env, project } = environmentById(ctx, one.environment_id);
	audit(
		ctx,
		project.workspace_id,
		action,
		{ type: 'sandbox', id: one.id, name: one.image },
		{ project_id: project.id, metadata: { environment: env.name, ...metadata } }
	);
}

const between = (value: unknown, least: number, most: number) =>
	typeof value === 'number' && value >= least && value <= most;

export const sandboxRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/environments/:environment/sandboxes',
		(ctx) => {
			const { env, project } = environmentById(ctx, ctx.params.environment ?? '');
			requireScope(ctx, 'sandboxes:run', project.id);
			const state = ctx.url.searchParams.get('state');
			const own = ctx.principal!.kind === 'token' ? actorOf(ctx.principal!).id : undefined;
			const all = (ctx.db.sandboxes ?? [])
				.filter((one) => one.environment_id === env.id)
				.filter((one) => !state || one.state === state)
				.filter((one) => own === undefined || one.created_by.id === own)
				.sort((a, b) => b.created_at.localeCompare(a.created_at));
			return json(200, paginate(ctx, all.map(view)));
		}
	],
	[
		'POST',
		'/v1/environments/:environment/sandboxes',
		(ctx) => {
			const { db, body } = ctx;
			const { env, project } = environmentById(ctx, ctx.params.environment ?? '');
			requireRole(ctx, project.workspace_id, 'developer');
			requireScope(ctx, 'sandboxes:run', project.id);
			if (!sandboxesOn(db)) fail(501, 'not_supported');
			if (computeOf(db, project).deploySettings?.sandboxes === 'off') fail(403, 'forbidden');
			const all = allOf(db);
			const image = str(body, 'image') || SANDBOX_IMAGE;
			const memory = body.memory_mb ?? Math.min(512, Math.max(128, Math.floor(all / 2)));
			const seconds = body.timeout_s ?? 900;
			validate([
				['image', /^[a-z0-9][\w./:@-]{0,510}$/.test(image), 'invalid_format'],
				['memory_mb', between(memory, 128, 8192), 'out_of_range'],
				['timeout_s', between(seconds, 60, LONGEST_S), 'out_of_range']
			]);
			if ((memory as number) > all) {
				const item = { field: 'memory_mb', code: 'does_not_fit', resource: 'memory', limit: all };
				throw new Problem(422, 'validation_failed', [item]);
			}
			const held = living(db).reduce((sum, one) => sum + one.memory_mb, 0);
			if (held + (memory as number) > all)
				throw new Problem(409, 'no_room', undefined, undefined, { 'retry-after': '30' });
			const by = actorOf(ctx.principal!) as MockSandbox['created_by'];
			const one: MockSandbox = {
				...made(env, image, by, Date.now()),
				memory_mb: memory as number,
				internet: body.internet !== false,
				timeout_s: seconds as number,
				ready: Date.now() + 1_800
			};
			(db.sandboxes ??= []).push(one);
			noted(ctx, one, 'sandbox.created', { memory_mb: one.memory_mb, internet: one.internet });
			return json(201, view(one));
		}
	],
	['GET', '/v1/sandboxes/:sandbox', (ctx) => json(200, view(found(ctx).one))],
	[
		'POST',
		'/v1/sandboxes/:sandbox/extend',
		(ctx) => {
			const { one } = found(ctx, true);
			alive(one);
			const seconds = ctx.body.timeout_s;
			validate([['timeout_s', between(seconds, 60, LONGEST_S), 'out_of_range']]);
			const last = Date.parse(one.started_at!) + LONGEST_S * 1000;
			const wanted = Math.min(Date.now() + (seconds as number) * 1000, last);
			one.ends_at = new Date(Math.max(wanted, Date.parse(one.ends_at!))).toISOString();
			return json(200, view(one));
		}
	],
	[
		'DELETE',
		'/v1/sandboxes/:sandbox',
		(ctx) => {
			const { one } = found(ctx, true);
			if (one.state !== 'ended') {
				over(one, 'ended');
				noted(ctx, one, 'sandbox.ended', { end: 'ended' });
			}
			return empty();
		}
	],
	[
		'POST',
		'/v1/sandboxes/:sandbox/ports',
		(ctx) => {
			const { one } = found(ctx, true);
			alive(one);
			const port = ctx.body.port;
			validate([['port', Number.isInteger(port) && between(port, 1, 65_535), 'out_of_range']]);
			let open = one.ports.find((each) => each.port === port);
			if (!open) {
				validate([['port', one.ports.length < 8, 'too_many']]);
				const address = `https://sbx-${randomToken(8).toLowerCase()}.apps.example.com`;
				const key = randomToken(32);
				open = {
					port: port as number,
					address,
					key,
					url: `${address}/?key=${key}`,
					as_localhost: false
				};
				one.ports.push(open);
			}
			open.as_localhost = ctx.body.as_localhost === true;
			const { as_localhost: _asked, ...answer } = open;
			void _asked;
			return json(200, answer);
		}
	]
];

const made = (
	env: Pick<MockEnvironment, 'id'>,
	image: string,
	by: MockSandbox['created_by'],
	at: number
): MockSandbox => ({
	id: uuid(at),
	environment_id: env.id,
	image,
	image_digest: `sha256:${uuid(at).replaceAll('-', '').repeat(2)}`,
	state: 'starting',
	end: null,
	detail: null,
	memory_mb: 512,
	cpus: 1,
	disk_mb: 1024,
	folder: '/work',
	internet: true,
	labels: {},
	created_by: by,
	created_at: new Date(at).toISOString(),
	started_at: null,
	ends_at: null,
	ended_at: null,
	ready: at + 1_200,
	timeout_s: 900,
	ports: []
});

/** Two that live and some that are over, in the production of the demo's shop. */
export function seedDemoSandboxes(
	db: MockDb,
	env: Pick<MockEnvironment, 'id'>,
	by: { owner: MockSandbox['created_by']; agent: MockSandbox['created_by'] }
): void {
	const MIN = 60_000;
	const at = (minutes: number) => Date.now() - minutes * MIN;
	const one = (minutes: number, image: string, who: MockSandbox['created_by'], more: object) => ({
		...made(env, image, who, at(minutes)),
		...more
	});
	const ended = (end: SandboxEnd, minutes: number, more: object = {}) => ({
		state: 'ended',
		end,
		ended_at: new Date(at(minutes)).toISOString(),
		...more
	});
	db.sandboxes = [
		one(9, 'python:3.14-slim', by.agent, { labels: { task: 'invoice-totals' }, timeout_s: 1_800 }),
		one(42, SANDBOX_IMAGE, by.owner, { memory_mb: 1024, timeout_s: 3_600 }),
		one(95, 'node:24-slim', by.agent, {
			labels: { task: 'csv-import' },
			internet: false,
			...ended('ended', 92)
		}),
		one(190, 'python:3.14-slim', by.agent, {
			labels: { task: 'sales-forecast' },
			...ended('out_of_memory', 188)
		}),
		one(26 * 60, 'docker.io/library/golang:1.27', by.owner, ended('time_over', 25 * 60)),
		one(50 * 60, 'ghcr.io/acme/tools:latest', by.owner, {
			...ended('failed', 50 * 60 - 1),
			detail: 'The image could not be loaded: ghcr.io says that it does not exist or is private.'
		})
	] as MockSandbox[];
}
