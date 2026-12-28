import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Addon } from '#lib/features/addons/api.js';
import type { AppCheck, ProjectApp } from '#lib/features/apps/api.js';
import type { AppBackup, AppBackups } from '#lib/features/apps/backups.js';
import type { Deployment, ServiceRuntime } from '#lib/features/compute/api.js';
import type { ServiceDefinition } from '#lib/features/compute/definitions-api.js';
import type { RepositoryLink } from '#lib/features/compute/deploys-api.js';
import type { Disk } from '#lib/features/compute/disks.js';
import { listensElsewhere } from '#lib/features/compute/other-port.js';
import type { Variable } from '#lib/api/types.js';
import { demoDb, uuid } from './db';
import { handle } from './handlers';

type Answer = {
	code?: string;
	errors?: { field: string; code: string }[];
	webhook_secret?: string | null;
	secret?: string;
	url?: string;
};

/** The demo's owner, in the project that has no repository and no service yet. */
function demo() {
	const db = demoDb();
	const account = db.accounts.find((one) => one.name.startsWith('Rani'))!;
	const at = new Date().toISOString();
	const session = {
		id: uuid(),
		account_id: account.id,
		created_at: at,
		last_seen_at: at,
		ip: '127.0.0.1',
		user_agent: 'vitest'
	};
	db.sessions.push(session);
	db.current_session = session.id;
	const project = db.projects.find((one) => one.name === 'Billing API')!;
	const env = db.environments.find(
		(one) => one.project_id === project.id && one.kind === 'production'
	)!;
	async function call<T>(method: string, path: string, body?: unknown) {
		const req = new Request(`http://localhost${path}`, {
			method,
			headers: body === undefined ? {} : { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const res = await handle(db, req, new URL(req.url));
		const text = await res.text();
		return { status: res.status, body: (text ? JSON.parse(text) : {}) as T & Answer };
	}
	const repository = `/v1/projects/${project.id}/repository`;
	return {
		link: (url: string, more: object = {}) =>
			call<RepositoryLink>('PUT', repository, { provider: 'git', url, ...more }),
		linked: async () => (await call<RepositoryLink>('GET', repository)).body,
		secret: () => call('POST', `${repository}/webhook-secret`),
		forget: () => call('DELETE', `${repository}/host-key`),
		deploy: (source: object = {}) =>
			call<Deployment>('POST', `/v1/environments/${env.id}/deployments`, {
				source: { type: 'git', ...source }
			}),
		deployment: async (id: string) => (await call<Deployment>('GET', `/v1/deployments/${id}`)).body,
		services: async () =>
			(await call<{ data: { name: string }[] }>('GET', `/v1/projects/${project.id}/services`)).body
				.data,
		variables: async () =>
			(await call<{ data: Variable[] }>('GET', `/v1/environments/${env.id}/variables`)).body.data,
		set: (key: string, body: object) =>
			call<Variable>('PUT', `/v1/environments/${env.id}/variables/${key}`, body),
		forgetVariable: (key: string) => call('DELETE', `/v1/environments/${env.id}/variables/${key}`),
		definition: async () =>
			(await call<{ data: ServiceDefinition[] }>('GET', `/v1/projects/${project.id}/services`)).body
				.data[0],
		configure: (id: string, config: object) =>
			call<ServiceDefinition>('PATCH', `/v1/services/${id}`, { config }),
		runs: async () =>
			(await call<{ data: ServiceRuntime[] }>('GET', `/v1/environments/${env.id}/services`)).body
				.data[0],
		disks: async () =>
			(await call<{ data: Disk[] }>('GET', `/v1/environments/${env.id}/disks`)).body.data,
		dropDisk: (id: string, confirm_name: string) =>
			call('DELETE', `/v1/environments/${env.id}/disks/${id}`, { confirm_name }),
		deployEmpty: () =>
			call<Deployment>('POST', `/v1/environments/${env.id}/deployments`, {
				source: { type: 'git' },
				empty_disks: true
			}),
		pick: (...apps: string[]) =>
			call<Deployment>('POST', `/v1/environments/${env.id}/deployments`, {
				source: { type: 'git' },
				apps
			}),
		check: (deployment_id: string, more: object = {}) =>
			call<AppCheck>('POST', `/v1/workspaces/${project.workspace_id}/apps/check`, {
				deployment_id,
				...more
			}),
		app: async () => (await call<ProjectApp>('GET', `/v1/projects/${project.id}/app`)).body,
		restart: (body: object = {}) => call('POST', `/v1/environments/${env.id}/restart`, body),
		backUp: () => call<AppBackup>('POST', `/v1/projects/${project.id}/app/backups`),
		backups: async () =>
			(await call<AppBackups>('GET', `/v1/projects/${project.id}/app/backups`)).body,
		restore: (backup_id: string) =>
			call<{ deployment_id: string }>('POST', `/v1/projects/${project.id}/app/restore`, {
				backup_id
			}),
		add: (slug: string) => call<Addon>('POST', `/v1/environments/${env.id}/addons`, { slug }),
		rename: (id: string, change: object) => call<Addon>('PATCH', `/v1/addons/${id}`, change)
	};
}
/** The deployment as it is `ms` later. */
async function later(at: ReturnType<typeof demo>, id: string, ms = 40_000) {
	vi.setSystemTime(Date.now() + ms);
	return at.deployment(id);
}

afterEach(() => vi.useRealTimers());

describe('a repository by its address in the mock', () => {
	it('keeps the key and the webhook of the same repository, and gives another one new ones', async () => {
		const at = demo();
		const first = await at.link('git@git.example.com:acme/shop.git');
		expect(first.body.git).toMatchObject({
			url: 'ssh://git@git.example.com/acme/shop',
			auth: 'key',
			host_key: null
		});
		expect(first.body.git?.public_key).toMatch(/^ssh-ed25519 \S+ oxarium-billing-api$/);
		expect(first.body.webhook_secret).toBeTruthy();

		const open = await at.link('https://git.example.com/acme/shop', { auth: 'key' });
		expect(open.body.git).toEqual(first.body.git);
		expect(open.body.webhook_secret).toBeNull();
		const other = await at.link('git@git.example.com:acme/blog.git');
		expect(other.body.git?.public_key).not.toBe(first.body.git?.public_key);
		expect(other.body.git?.webhook.url).not.toBe(first.body.git?.webhook.url);
	});

	it('refuses what the server refuses, field by field', async () => {
		const at = demo();
		const codes = async (url: string, more?: object) => (await at.link(url, more)).body.errors;
		expect(await codes('http://gitlab.com/acme/shop')).toEqual([
			{ field: 'url', code: 'invalid_format' }
		]);
		expect(await codes('https://gitlab.com/acme/shop', { auth: 'token' })).toEqual([
			{ field: 'token', code: 'required' }
		]);
		expect(await codes('https://git.example.com:8443/acme/shop', { auth: 'key' })).toEqual([
			{ field: 'url', code: 'ssh_address_required' }
		]);
	});

	it('builds the default branch, and learns its name, the commit and the server', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link('git@git.example.com:acme/private-shop.git');
		const made = await at.deploy();
		expect(made.status).toBe(201);
		expect(made.body.git).toMatchObject({ sha: null, branch: null, author: null });
		vi.setSystemTime(Date.now() + 40_000);
		const done = await at.deployment(made.body.id);
		expect(done.status).toBe('ready');
		expect(done.git?.sha).toMatch(/^[0-9a-f]{40}$/);
		expect(done.git?.branch).toBe('main');
		expect((await at.services()).map((one) => one.name)).toEqual(['web']);

		const link = await at.linked();
		expect(link.production_branch).toBe('main');
		expect(link.git?.host_key?.learned).toBe(true);
		expect((await at.forget()).status).toBe(204);
		expect((await at.linked()).git?.host_key).toBeNull();
	});

	it('cannot read a private repository without a key', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link('https://github.com/acme/private-shop');
		const made = await at.deploy();
		vi.setSystemTime(Date.now() + 40_000);
		const failed = await at.deployment(made.body.id);
		expect(failed).toMatchObject({ status: 'failed', status_message: 'source_fetch_failed' });
		expect(failed.status_detail).toContain('github.com');
		expect((await at.linked()).production_branch).toBeNull();

		await at.link('https://github.com/acme/private-shop', { auth: 'key' });
		const again = await at.deploy();
		vi.setSystemTime(Date.now() + 40_000);
		expect((await at.deployment(again.body.id)).status).toBe('ready');
	});

	it('shows a new webhook secret once', async () => {
		const at = demo();
		expect((await at.secret()).status).toBe(404);
		const { body } = await at.link('https://gitlab.com/acme/shop');
		const made = await at.secret();
		expect(made.body.url).toBe(body.git?.webhook.url);
		expect(made.body.secret).not.toBe(body.webhook_secret);
		expect(JSON.stringify(await at.linked())).not.toContain(made.body.secret);
	});
});

describe('what a repository needs beside its code in the mock', () => {
	it('makes a key and a database once, and offers the rest', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.forgetVariable('DATABASE_URL');
		await at.link('https://gitlab.com/acme/laravel-shop');
		const first = await later(at, (await at.deploy()).body.id);
		expect(first.status).toBe('ready');
		expect(first.builds[0]).toMatchObject({ builder: 'php', framework: 'Laravel' });
		expect(first.release_command?.state).toBe('succeeded');
		expect(first.needs).toMatchObject({ database: 'made', addons: [{ slug: 'redis' }] });
		expect(first.needs?.made).toEqual(expect.arrayContaining(['APP_KEY', 'DB_HOST']));
		expect(first.needs?.variables.map((one) => one.key)).toContain('MAIL_HOST');
		expect(first.needs?.address).toEqual(['APP_URL']);
		const managed = (await at.variables()).filter((one) => one.managed).map((one) => one.key);
		expect(managed).toEqual(expect.arrayContaining(['DATABASE_URL', 'DB_PASSWORD']));
		expect(managed).not.toContain('APP_KEY');

		// Redis is there under the names that the code reads, and is not offered again.
		const redis = await at.add('redis');
		expect(redis.status).toBe(201);
		// What its code calls the parts of the address stands beside the variables of the catalogue.
		expect(redis.body.names).toEqual([
			{ key: 'REDIS_HOST', part: 'host', text: 'redis' },
			{ key: 'REDIS_PASSWORD', part: 'password', text: '••••••••' },
			{ key: 'REDIS_PORT', part: 'port', text: '6379' }
		]);
		const fewer = await at.rename(redis.body.id, {
			names: { REDIS_HOST: 'host', REDIS_PASSWORD: 'password' }
		});
		expect(fewer.body.names.map((one) => one.key)).toEqual(['REDIS_HOST', 'REDIS_PASSWORD']);
		expect((await at.variables()).map((one) => one.key)).not.toContain('REDIS_PORT');
		await at.set('MAIL_HOST', { value: 'smtp.example.com' });
		const second = await later(at, (await at.deploy()).body.id);
		expect(second.needs).toMatchObject({ made: [], database: 'there', addons: [] });
		expect(second.needs?.variables.map((one) => one.key)).not.toContain('MAIL_HOST');
	});

	it('names a variable that a build did not see, and goes on once it does', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link('https://gitlab.com/acme/checkout');
		await at.set('STRIPE_SECRET_KEY', { value: 'sk' });
		expect((await at.variables()).find((one) => one.key === 'STRIPE_SECRET_KEY')?.build).toBe(
			false
		);
		const failed = await later(at, (await at.deploy()).body.id);
		expect(failed).toMatchObject({ status: 'failed', status_message: 'build_failed' });
		expect(failed.needs?.build).toEqual(['STRIPE_SECRET_KEY']);

		// Its value stays as it is.
		expect((await at.set('STRIPE_SECRET_KEY', { build: true })).body.build).toBe(true);
		expect((await at.set('NOT_THERE', { build: true })).status).toBe(422);
		expect((await at.set('VITE_API_URL', { value: '/api' })).body.build).toBe(true);
		const again = await later(at, (await at.deploy()).body.id);
		expect(again).toMatchObject({ status: 'ready', needs: null });
	});

	it('does not start without a key that nobody has set', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link('https://gitlab.com/acme/mailer');
		const failed = await later(at, (await at.deploy()).body.id);
		expect(failed).toMatchObject({ status: 'failed', status_message: 'unhealthy' });
		expect(failed.needs?.variables.map((one) => one.key)).toEqual(['MAIL_FROM', 'RESEND_API_KEY']);
		await at.set('RESEND_API_KEY', { value: 're_1' });
		expect((await later(at, (await at.deploy()).body.id)).status).toBe('ready');
	});

	it('may listen on another port than the one it is asked on', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link('https://gitlab.com/acme/kiosk');
		const failed = await later(at, (await at.deploy()).body.id);
		expect(listensElsewhere(failed)).toEqual({ service: 'web', port: 3000 });
	});
});

describe('the disks of a service in the mock', () => {
	/** A repository whose first deployment is live. */
	async function live(address: string) {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link(`https://gitlab.com/acme/${address}`);
		return { at, first: await later(at, (await at.deploy()).body.id) };
	}

	it('gives a service that has never run the one that its code needs', async () => {
		const { at, first } = await live('sqlite-notes');
		expect(first.needs).toMatchObject({
			made: ['SQLITE_FILE'],
			disks: [{ service_name: 'web', path: '/data', made: true }]
		});
		expect(first.builds[0].strategy).toBe('rolling');
		expect((await at.definition()).config.disks).toEqual({ data: '/data' });
		expect((await at.variables()).map((one) => one.key)).toContain('SQLITE_FILE');
		expect(await at.disks()).toMatchObject([
			{ name: 'web/data', path: '/data', in_use: true, backed_up: true, lost_at: null }
		]);
		expect(await at.runs()).toMatchObject({ max_replicas: 1, replicas: 1 });
		// It has it by now.
		const second = await later(at, (await at.deploy()).body.id);
		expect(second).toMatchObject({ status: 'ready', needs: null });
		expect(second.builds[0].strategy).toBe('recreate');
		expect(await at.disks()).toHaveLength(1);
	});

	it('asks where one runs already, and where only the code knows the file', async () => {
		const { at, first } = await live('sqlite-later');
		expect(first.needs).toBeNull();
		const second = await later(at, (await at.deploy()).body.id);
		expect(second.needs?.disks).toEqual([
			{
				service_name: 'web',
				path: '/data',
				variables: { SQLITE_FILE: '/data/app.db' },
				made: false,
				only_read: false
			}
		]);
		expect(await at.disks()).toEqual([]);

		const inside = await live('sqlite-inside');
		expect(inside.first.needs?.disks).toMatchObject([{ path: null, variables: {}, made: false }]);
	});

	it('takes a folder of its own only', async () => {
		const { at } = await live('sqlite-notes');
		const { id } = await at.definition();
		const said = async (disks: object) =>
			(await at.configure(id, { disks })).body.errors?.map((one) => `${one.field} ${one.code}`);
		expect(await said({ data: '/etc' })).toEqual(['config.disks.data invalid_value']);
		expect(await said({ data: '/app' })).toEqual(['config.disks.data invalid_value']);
		expect(await said({ data: 'data' })).toEqual(['config.disks.data invalid_value']);
		expect(await said({ data: '/data/../etc' })).toEqual(['config.disks.data invalid_value']);
		expect(await said({ a: '/data', b: '/data/b' })).toEqual(['config.disks.b invalid_value']);
		expect(await said({ 'Big Files': '/data' })).toEqual(['config.disks.Big Files invalid_format']);
		expect(await said({ data: '/app/data', files: '/var/lib/files' })).toBeUndefined();
	});

	it('keeps one that the settings do not name any more until its name is typed', async () => {
		const { at } = await live('sqlite-notes');
		const { id } = await at.definition();
		const [disk] = await at.disks();
		expect((await at.dropDisk(disk.id, disk.name)).body.code).toBe('volume_in_use');
		await at.configure(id, { disks: {} });
		expect((await at.dropDisk(disk.id, disk.name)).body.code).toBe('volume_in_use');
		await later(at, (await at.deploy()).body.id);
		expect(await at.disks()).toMatchObject([{ name: 'web/data', path: null, in_use: false }]);
		expect((await at.dropDisk(disk.id, 'web')).body.code).toBe('confirmation_mismatch');
		expect((await at.dropDisk(disk.id, disk.name)).status).toBe(204);
		expect(await at.disks()).toEqual([]);
	});

	it('backs them up, and restarts what serves with those of a backup', async () => {
		const { at } = await live('sqlite-notes');
		const made = await at.backUp();
		expect(made.status).toBe(201);
		vi.setSystemTime(Date.now() + 10_000);
		const { data, disks } = await at.backups();
		expect(disks).toMatchObject([{ name: 'web/data', backed_up: true }]);
		expect(data[0]).toMatchObject({ state: 'done', disks: [{ name: 'web/data' }] });
		const { body } = await at.restore(data[0].id);
		const back = await later(at, body.deployment_id);
		expect(back).toMatchObject({
			status: 'ready',
			needs: null,
			source: { type: 'deployment', kind: 'restart' }
		});
		expect((await at.backups()).restore?.state).toBe('done');
	});
});

describe('a compose file of a repository in the mock', () => {
	it('is offered beside the apps, and becomes an app of its own', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link('https://github.com/acme/voting-app');
		const asked = await later(at, (await at.deploy()).body.id);
		expect(asked).toMatchObject({ status: 'failed', status_message: 'detection_failed' });
		expect(asked.choice?.apps.map((one) => one.name)).toEqual(['result', 'vote', 'worker']);
		const listed = asked.choice?.compose?.services ?? [];
		expect(listed.filter((one) => one.started)).toHaveLength(5);
		expect(listed.find((one) => one.name === 'seed')).toMatchObject({
			built: true,
			started: false
		});

		const { body: check } = await at.check(asked.id);
		expect(check).toMatchObject({ errors: [], questions: [], web_choices: [] });
		expect(check.web.map((one) => one.service)).toEqual(['vote', 'result']);
		expect(check.services.filter((one) => one.built)).toHaveLength(3);
		expect(check.databases).toMatchObject([{ shared: false, reason: 'not_manageable' }]);

		const made = await at.deploy({ compose_file: 'docker-compose.yml' });
		expect(made.body.source.compose_file).toBe('docker-compose.yml');
		expect(await later(at, made.body.id, 16_000)).toMatchObject({ status: 'releasing' });
		const done = await later(at, made.body.id);
		expect(done.status).toBe('ready');
		expect(done.builds.map((one) => one.service_name).sort()).toEqual([
			'db',
			'redis',
			'result',
			'vote',
			'worker'
		]);
		const app = await at.app();
		expect(app).toMatchObject({ slug: null, file: 'docker-compose.yml' });
		expect(app.web.map((one) => one.service_name)).toEqual(['vote', 'result']);

		// Every later deployment runs the file, and no single app of the repository any more.
		expect((await at.deploy()).body.source.compose_file).toBe('docker-compose.yml');
		expect((await at.pick('vote')).status).toBe(409);
	});

	it('says what it needs before anything runs, and what stands in its way', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link('https://github.com/acme/full-stack');
		const asked = await later(at, (await at.deploy()).body.id);
		const needs = (all: AppCheck) =>
			all.questions.filter((one) => !one.optional).map((one) => one.name);
		expect(needs((await at.check(asked.id)).body)).toEqual([
			'FIRST_SUPERUSER',
			'FIRST_SUPERUSER_PASSWORD'
		]);
		const values = { FIRST_SUPERUSER: 'rani@example.com' };
		const without = await at.deploy({ compose_file: 'compose.yml', values });
		const failed = await later(at, without.body.id);
		expect(failed).toMatchObject({
			status_message: 'config_invalid',
			status_detail: '`compose.yml` needs a value for FIRST_SUPERUSER_PASSWORD'
		});
		// What was answered is not asked again.
		expect(needs((await at.check(failed.id)).body)).toEqual(['FIRST_SUPERUSER_PASSWORD']);
		expect((await at.check(asked.id)).status).toBe(422);
		const rest = { FIRST_SUPERUSER_PASSWORD: 'correct horse' };
		const made = await at.deploy({ compose_file: 'compose.yml', values: rest });
		await later(at, made.body.id);
		expect((await later(at, made.body.id)).status).toBe('ready');
		expect((await at.app()).databases).toMatchObject([{ shared: true }]);
	});

	it('runs what people do by hand before the service that needs it, unless told otherwise', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link('https://github.com/acme/full-stack');
		const asked = await later(at, (await at.deploy()).body.id);
		const found = { service: 'backend', command: 'bash scripts/prestart.sh' };
		expect((await at.check(asked.id)).body.release).toEqual([found]);
		const values = { FIRST_SUPERUSER: 'rani@example.com', FIRST_SUPERUSER_PASSWORD: 'horse' };
		const release = { backend: 'exit 1' };
		const said = { compose_file: 'compose.yml', values, settings: { release } };
		const failed = await at.deploy(said);
		await later(at, failed.body.id);
		const ended = await later(at, failed.body.id);
		expect(ended).toMatchObject({
			status_message: 'release_command_failed',
			status_detail: 'service `backend`: the release command exited with code 1'
		});
		expect((await at.check(ended.id)).body.release).toEqual([{ ...found, command: 'exit 1' }]);

		const without = await at.deploy({ compose_file: 'compose.yml', settings: { release: {} } });
		await later(at, without.body.id);
		const done = await later(at, without.body.id);
		expect(done.status).toBe('ready');
		// Its database is one of the server's own, so that is no service here.
		expect(done.builds.map((one) => one.service_name).sort()).toEqual(['backend', 'frontend']);
	});

	it('says at once what no server allows', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });

		const other = demo();
		await other.link('https://github.com/acme/homelab');
		const refused = await later(other, (await other.deploy()).body.id);
		expect(refused.choice?.apps).toEqual([]);
		const { errors } = (await other.check(refused.id)).body;
		expect(errors.map((one) => one.code)).toEqual(['docker_socket']);
	});
});
