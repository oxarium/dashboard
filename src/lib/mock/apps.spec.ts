import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
	AppCheck,
	AppInstalled,
	AppsDatabase,
	AppSummary,
	ProjectApp
} from '#lib/features/apps/api.js';
import { CATEGORIES } from '#lib/features/apps/words.js';
import type { AppBackup, AppBackups } from '#lib/features/apps/backups.js';
import type { ServiceRuntime } from '#lib/features/compute/api.js';
import catalogue from './apps-catalog.json';
import { demoDb, uuid, type MockDb } from './db';
import { handle } from './handlers';

/** Signs in as a demo person by first name: Rani (owner), Budi (viewer). */
function as(db: MockDb, first: string): void {
	const account = db.accounts.find((a) => a.name.startsWith(first))!;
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
}

async function call<T>(db: MockDb, method: string, path: string, body?: unknown) {
	const req = new Request(`http://localhost${path}`, {
		method,
		headers: body === undefined ? {} : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const res = await handle(db, req, new URL(req.url));
	const text = await res.text();
	return {
		status: res.status,
		body: (text ? JSON.parse(text) : {}) as T & { code?: string; findings?: AppCheck['errors'] }
	};
}

const workspace = (db: MockDb) => db.workspaces.find((w) => w.slug === 'acme')!.id;
function demo(first = 'Rani') {
	const db = demoDb();
	as(db, first);
	return { db, ws: `/v1/workspaces/${workspace(db)}/apps` };
}

const FILE = `services:
  web:
    image: nginx:1.29
    ports: ["8080:80", "8443:443"]
    volumes:
      - /srv/site:/usr/share/nginx/html
    environment:
      TITLE: \${TITLE:?What is it called?}
      LANG: \${LANG:-en}
  db:
    image: postgres:18
    environment:
      POSTGRES_PASSWORD: secret
    volumes:
      - data:/var/lib/postgresql
volumes:
  data:
`;

afterEach(() => vi.useRealTimers());

describe('the app store in the mock', () => {
	it('checks every app of the catalogue without a complaint', async () => {
		const { db, ws } = demo();
		const list = await call<{ data: AppSummary[] }>(db, 'GET', '/v1/apps');
		expect(list.body.data).toHaveLength(catalogue.apps.length);
		for (const app of list.body.data) {
			expect(CATEGORIES, app.slug).toContain(app.category);
			expect(app.logo_url, app.slug).not.toBe('');
			const { body } = await call<AppCheck>(db, 'POST', `${ws}/check`, { slug: app.slug });
			expect(body.errors, app.slug).toEqual([]);
			const pages = body.services.filter((one) => one.kind === 'web');
			expect(pages.length, app.slug).toBe(app.alone ? 1 : 0);
			expect(body.download_bytes, app.slug).toBeGreaterThan(0);
			expect(body.databases.length > 0, app.slug).toBe(app.managed.includes('postgres'));
		}
	});

	it('installs one: its services come up one after the other, then it says how to sign in', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { db, ws } = demo();
		const made = await call<AppInstalled>(db, 'POST', ws, { slug: 'nextcloud', name: 'Files' });
		expect(made.status).toBe(201);
		const { project } = made.body;
		expect(project.app).toMatchObject({ slug: 'nextcloud', name: 'Nextcloud' });
		const env = db.environments.find((e) => e.project_id === project.id)!;
		const services = async () =>
			(
				await call<{ data: ServiceRuntime[] }>(db, 'GET', `/v1/environments/${env.id}/services`)
			).body.data.map((one) => one.status);
		vi.setSystemTime(Date.now() + 1_500);
		expect((await services()).filter((one) => one === 'starting')).toHaveLength(1);
		vi.setSystemTime(Date.now() + 30_000);
		expect(new Set(await services())).toEqual(new Set(['running']));
		const { body } = await call<ProjectApp>(db, 'GET', `/v1/projects/${project.id}/app`);
		expect(body.databases).toMatchObject([{ service: 'db', shared: true }]);
		expect(body.volumes.length).toBeGreaterThan(0);
		expect(body.web[0]?.url).toMatch(/^https?:/);
		expect(body.login?.user).toBe('admin');
		expect(body.login?.password).toMatch(/\w{12,}/);
		// Somebody who only looks does not see a password.
		as(db, 'Budi');
		expect(
			(await call<ProjectApp>(db, 'GET', `/v1/projects/${project.id}/app`)).body.login
		).toBeNull();
	});

	it('keeps one Postgres for all apps, made with the first that needs it', async () => {
		const { db, ws } = demo();
		const ask = () => call<AppsDatabase>(db, 'GET', `${ws}/database`);
		const install = (slug: string) => call<AppInstalled>(db, 'POST', ws, { slug, name: slug });
		await install('memos');
		expect((await ask()).status).toBe(404);
		await install('umami');
		const { id } = (await ask()).body.database;
		await install('miniflux');
		const { database, apps } = (await ask()).body;
		expect(database.id).toBe(id);
		expect(apps.map((one) => one.project_name)).toEqual(['umami', 'miniflux']);
		// It belongs to no project, and no project is told about it.
		expect(database).toMatchObject({ kind: 'apps', project_id: null, connection: { users: {} } });
	});

	it('starts the Postgres of the file when asked to', async () => {
		const { db, ws } = demo();
		const shared = await call<AppCheck>(db, 'POST', `${ws}/check`, { slug: 'umami' });
		const own = await call<AppCheck>(db, 'POST', `${ws}/check`, {
			slug: 'umami',
			managed: { db: false }
		});
		expect(shared.body.services.map((one) => one.compose_name)).toEqual(['umami']);
		expect(own.body.services.map((one) => one.compose_name)).toEqual(['umami', 'db']);
		expect(own.body.databases).toMatchObject([{ shared: false, reason: 'chosen' }]);
	});

	it('calls an optional setting by its label, and notes a disk that two services share', async () => {
		const { db, ws } = demo();
		const { body } = await call<AppCheck>(db, 'POST', `${ws}/check`, { slug: 'nextcloud' });
		expect(body.questions).toMatchObject([
			{ name: 'ADMIN_USER', label: 'Admin user name', default: 'admin' }
		]);
		expect(body.variables).toEqual([]);
		expect(body.errors).toEqual([]);
		expect(body.notes.map((one) => [one.code, one.service])).toEqual([['shared_disk', 'cron']]);
	});

	it('says what an own file cannot have, asks what it leaves open, and installs the rest', async () => {
		const { db, ws } = demo();
		const first = await call<AppCheck>(db, 'POST', `${ws}/check`, { compose: FILE });
		expect(first.body.errors.map((one) => [one.code, one.line])).toEqual([
			['host_path', 6],
			['needs_answer', 8]
		]);
		expect(first.body.errors[1]?.key).toBe('values.TITLE');
		expect(first.body.questions).toMatchObject([
			{ name: 'TITLE', label: 'What is it called?', optional: false, generated: false }
		]);
		expect(first.body.variables).toEqual([{ name: 'LANG', default: 'en' }]);
		expect(first.body.notes.map((one) => one.code)).toEqual(['port_not_opened']);
		// One service, two ports: the first is the page, the other could be it as well.
		expect(first.body.web).toEqual([{ service: 'web', port: 80 }]);
		expect(first.body.web_choices.map((one) => one.port)).toEqual([80, 443]);
		expect(first.body.databases).toMatchObject([{ service: 'db', shared: true }]);

		const refused = await call(db, 'POST', ws, { compose: FILE, name: 'Shop' });
		expect(refused.status).toBe(422);
		expect(refused.body.code).toBe('compose_not_supported');
		expect(refused.body.findings).toHaveLength(2);

		const compose = FILE.replace('/srv/site:', './site:');
		const second = await call<AppCheck>(db, 'POST', `${ws}/check`, { compose });
		expect(second.body.volumes).toEqual([{ name: 'site', services: ['web'] }]);
		expect(second.body.notes.map((one) => one.code)).toContain('folder_to_disk');
		const values = { TITLE: 'Shop' };
		const made = await call<AppInstalled>(db, 'POST', ws, { compose, name: 'Shop', values });
		expect(made.status).toBe(201);
		expect(made.body.project.app).toEqual({ slug: null, name: 'Shop', logo_url: null });

		// Changed where it runs: what was answered is not asked again, a new name is.
		const changed = await call<AppCheck>(db, 'POST', `${ws}/check`, {
			project_id: made.body.project.id,
			compose: compose.replace('LANG:', 'COLOR: ${COLOR:?}\n      LANG:')
		});
		expect(changed.body.questions.map((one) => one.name)).toEqual(['COLOR']);
		expect(changed.body.errors.map((one) => one.code)).toEqual(['needs_answer']);
	});

	it('lets a service end that is only there to do its work', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { db, ws } = demo();
		const compose = `services:
  web:
    image: ghcr.io/example/shop:4.2
    restart: always
    ports: ["80:80"]
    depends_on:
      setup: { condition: service_completed_successfully }
  setup:
    image: ghcr.io/example/shop:4.2
    restart: "no"
`;
		const made = await call<AppInstalled>(db, 'POST', ws, { compose, name: 'Shop' });
		expect(made.status).toBe(201);
		const env = db.environments.find((e) => e.project_id === made.body.project.id)!;
		const at = `/v1/environments/${env.id}`;
		const services = async () =>
			(await call<{ data: ServiceRuntime[] }>(db, 'GET', `${at}/services`)).body.data;
		expect((await services()).some((one) => one.ended)).toBe(false);
		vi.setSystemTime(Date.now() + 60_000);
		const seen = async () =>
			(await services()).map((one) => [one.service_name, one.status, one.ended ?? false]);
		const good = [
			['setup', 'stopped', true],
			['web', 'running', false]
		];
		expect((await seen()).sort()).toEqual(good);
		expect((await call(db, 'POST', `${at}/restart`, {})).status).toBe(204);
		vi.setSystemTime(Date.now() + 60_000);
		expect((await seen()).sort()).toEqual(good);
	});

	it('makes the secrets of an own file, and leaves the others to whoever knows them', async () => {
		const { db, ws } = demo();
		const compose = `services:
  app:
    image: example/app:1
    env_file: .env
    ports: ["80:80"]
    environment:
      JWT_SECRET: \${JWT_SECRET}
      SMTP_PASSWORD: \${SMTP_PASSWORD}
    volumes:
      - uploads:/uploads
      - ./app.conf:/etc/app.conf
`;
		const { body } = await call<AppCheck>(db, 'POST', `${ws}/check`, { compose });
		expect(body.questions.map((one) => [one.name, one.optional, one.generated])).toEqual([
			['JWT_SECRET', true, true],
			['SMTP_PASSWORD', true, false]
		]);
		expect(body.notes.map((one) => one.code)).toEqual(['env_file', 'disk_added']);
		expect(body.errors.map((one) => one.code)).toEqual(['file_not_here']);
	});

	it('names the line of a file nobody can read', async () => {
		const { db, ws } = demo();
		const { status, body } = await call(db, 'POST', `${ws}/check`, {
			compose: 'services:\n  web:\n    image: a\n      ports: b\n'
		});
		expect(status).toBe(422);
		expect(body.code).toBe('compose_invalid');
		expect(body.findings).toMatchObject([{ code: 'invalid', line: 4 }]);
	});

	it('backs up the disks, restores them and takes the restore back', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { db, ws } = demo();
		const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
		const made = await call<AppInstalled>(db, 'POST', ws, { slug: 'wordpress', name: 'Blog' });
		const at = `/v1/projects/${made.body.project.id}/app`;
		const env = db.environments.find((e) => e.project_id === made.body.project.id)!;
		const page = async () => (await call<AppBackups>(db, 'GET', `${at}/backups`)).body;
		const serves = async () =>
			(await call<{ data: ServiceRuntime[] }>(db, 'GET', `/v1/environments/${env.id}/services`))
				.body.data;
		later(60_000);
		const names = (await page()).disks.map((disk) => disk.name);
		expect(names.length).toBeGreaterThan(0);
		expect(await page()).toMatchObject({ data: [], reason: null, restore: null, undo_until: null });

		const asked = await call<AppBackup>(db, 'POST', `${at}/backups`);
		expect(asked.status).toBe(201);
		expect(asked.body).toMatchObject({ why: 'asked', state: 'waiting', bytes: null });
		expect((await call(db, 'POST', `${at}/backups`)).body.code).toBe('backup_running');
		later(2_000);
		expect((await page()).data[0]).toMatchObject({
			state: 'running',
			progress: { phase: 'reading' }
		});
		later(10_000);
		const [saved] = (await page()).data;
		expect(saved).toMatchObject({ state: 'done', whole: true, problem: null, progress: null });
		expect(saved.disks?.map((disk) => disk.name)).toEqual(names);

		// The app goes on while the new disks are filled.
		const restore = { backup_id: saved.id, version: 'then' };
		const started = await call<{ deployment_id: string }>(db, 'POST', `${at}/restore`, restore);
		expect(started.status).toBe(201);
		later(2_000);
		expect((await page()).restore).toMatchObject({ state: 'running', undo: false, disks: names });
		expect(new Set((await serves()).map((one) => one.status))).toEqual(new Set(['running']));
		expect((await call(db, 'POST', `${at}/restore`, restore)).body.code).toBe(
			'deployment_in_progress'
		);
		later(60_000);
		await serves();
		const done = await page();
		expect(done.restore).toMatchObject({
			state: 'done',
			deployment_id: started.body.deployment_id
		});
		expect(Date.parse(done.undo_until!)).toBeGreaterThan(Date.now());

		expect((await call(db, 'DELETE', `${at}/restore`)).status).toBe(201);
		later(60_000);
		await serves();
		expect(await page()).toMatchObject({
			restore: { state: 'done', undo: true },
			undo_until: null
		});
		expect((await call(db, 'DELETE', `${at}/restore`)).body.code).toBe('no_rollback_target');
	});

	it('waits for somebody when the disks went with a lost server', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { db, ws } = demo();
		const made = await call<AppInstalled>(db, 'POST', ws, { slug: 'memos', name: 'Notes' });
		const at = `/v1/projects/${made.body.project.id}/app`;
		const env = db.environments.find((e) => e.project_id === made.body.project.id)!;
		const services = async () =>
			(await call<{ data: ServiceRuntime[] }>(db, 'GET', `/v1/environments/${env.id}/services`))
				.body.data;
		vi.setSystemTime(Date.now() + 60_000);
		await services();
		for (const one of db.compute![env.project_id].runtimes)
			Object.assign(one, { status: 'stopped', status_message: 'disk_lost' });
		expect((await services())[0]).toMatchObject({ status_message: 'disk_lost' });
		expect((await call(db, 'GET', `${at}/backups`)).body).toMatchObject({
			reason: 'disks_lost',
			next_at: null
		});
		expect((await call(db, 'POST', `${at}/update`, {})).body.code).toBe('disks_lost');
		const empty = await call(db, 'POST', `${at}/update`, { empty_disks: true });
		expect(empty.status).toBe(201);
		vi.setSystemTime(Date.now() + 60_000);
		expect((await services())[0]).toMatchObject({ status: 'running', status_message: null });
	});
});
