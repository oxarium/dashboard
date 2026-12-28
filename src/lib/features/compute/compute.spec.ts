import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { describe, expect, it } from 'vitest';
import type { Deployment, Domain, ServiceRuntime } from './api';
import { canCancel, IN_FLIGHT, linesStillCome } from './api';
import {
	canScale,
	deploymentFailure,
	deploymentTitle,
	idleDuration,
	lineKeys,
	memoryLimit,
	memoryUsed,
	needsRecords,
	ofComposeFile,
	refusedByCa,
	retryAt,
	serviceProblem,
	serviceStatusView,
	shortSha,
	stageIndex,
	stageOf,
	stagesOf,
	STAGES
} from './status';

const deployment = (over: Partial<Deployment>): Deployment => ({
	id: 'd1',
	number: 3,
	project_id: 'p',
	environment_id: 'e',
	status: 'ready',
	status_message: null,
	status_detail: null,
	awaited_images: null,
	source: { type: 'git' },
	trigger: 'api',
	git: null,
	builds: [],
	migrations: null,
	release_command: null,
	approval_id: null,
	schema_newer: false,
	created_by: { type: 'system', id: null, name: 'System' },
	created_at: '2026-12-12T00:00:00Z',
	started_at: null,
	finished_at: null,
	...over
});

describe('faults of our servers on the hosted edition', () => {
	it('are said as ours, with no server or node in the words', () => {
		for (const locale of ['en', 'id'] as const) {
			overwriteGetLocale(() => locale);
			const hosted = [
				serviceProblem('unschedulable', true),
				serviceProblem('node_down', true),
				deploymentFailure('insufficient_capacity', true)
			];
			for (const text of hosted) expect(text).not.toMatch(/server|node/i);
			expect(serviceProblem('node_down', true)).not.toBe(serviceProblem('node_down'));
			// What is the reader's own to fix reads the same on both.
			expect(serviceProblem('crash_loop', true)).toBe(serviceProblem('crash_loop'));
			expect(deploymentFailure('build_failed', true)).toBe(deploymentFailure('build_failed'));
		}
		overwriteGetLocale(() => 'en');
	});
});

describe('a service whose image was lost with the old server', () => {
	it('says so and asks for a deployment, in both languages', () => {
		overwriteGetLocale(() => 'en');
		expect(serviceProblem('image_lost')).toBe('The image was on the old server. Deploy again.');
		expect(serviceProblem('disk_lost')).toMatch(/start empty/);
		overwriteGetLocale(() => 'id');
		expect(serviceProblem('image_lost')).toBe('Image-nya ada di server lama. Deploy lagi.');
		expect(serviceProblem('disk_lost')).toMatch(/mulai kosong/);
		overwriteGetLocale(() => 'en');
	});
});

describe('deployment stages', () => {
	it('walks queued → building → migrating → releasing → ready in order', () => {
		const order = (['queued', 'building', 'migrating', 'releasing', 'ready'] as const).map(
			stageIndex
		);
		expect(order).toEqual([0, 1, 2, 3, 4]);
		expect(STAGES).toHaveLength(5);
	});
	it('places a planned or held deployment before migrations', () => {
		expect(stageIndex('planned')).toBe(2);
		expect(stageIndex('awaiting_approval')).toBe(2);
		expect(stageIndex('awaiting_upload')).toBe(0);
	});
	it('has nothing to build and nothing to migrate for an app from a compose file', () => {
		const stages = stagesOf({ type: 'compose' });
		expect(stages).toEqual(['queued', 'releasing', 'ready']);
		expect(stageOf(stages, 'releasing')).toBe(1);
		expect(stageOf(stages, 'failed')).toBe(-1);
		expect(stagesOf({ type: 'images' })).toBe(STAGES);
	});
	it('builds what a compose file of the repository lists, and backs up where others migrate', () => {
		const stages = stagesOf({ type: 'git', compose_file: 'docker-compose.yml' });
		expect(stages).toEqual(['queued', 'building', 'releasing', 'ready']);
		expect(stageOf(stages, 'planned')).toBe(2);
		expect(stageOf(stagesOf({ type: 'compose' }), 'planned')).toBe(1);
		expect(stagesOf({ type: 'git', compose_file: null })).toBe(STAGES);
	});
	it('has no stage once a deployment ended without becoming ready', () => {
		for (const status of ['failed', 'canceled', 'superseded'] as const)
			expect(stageIndex(status)).toBe(-1);
	});
	it('never offers cancel once migrations started', () => {
		for (const status of ['migrating', 'releasing', 'ready', 'failed'] as const)
			expect(canCancel({ status, awaited_images: null })).toBe(false);
		// Waiting for approval is not moving (no polling), but can still be cancelled.
		expect(canCancel({ status: 'awaiting_approval', awaited_images: null })).toBe(true);
		expect(IN_FLIGHT.has('awaiting_approval')).toBe(false);
	});
	it("offers cancel while an app's update only waits for its images", () => {
		expect(canCancel({ status: 'releasing', awaited_images: { held: 1, needed: 3 } })).toBe(true);
	});
});

describe("a deployment's output", () => {
	it('is asked for while it moves, and for two minutes after its end', () => {
		const ended = { status: 'failed', finished_at: '2026-12-12T00:10:00Z' } as const;
		const at = (seconds: number) => Date.parse(ended.finished_at) + seconds * 1000;
		expect(linesStillCome({ status: 'building', finished_at: null })).toBe(true);
		expect(linesStillCome(ended, at(119))).toBe(true);
		expect(linesStillCome(ended, at(121))).toBe(false);
		expect(linesStillCome({ status: 'awaiting_approval', finished_at: null })).toBe(false);
	});
	it('has a key for each line, also for those of one moment', () => {
		expect(lineKeys([{ ts: 'a' }, { ts: 'b' }, { ts: 'b' }])).toEqual(['a-0', 'b-0', 'b-1']);
	});
	it('keeps the keys when lines come in before and after', () => {
		const some = [{ ts: 'b' }, { ts: 'c' }];
		const more = lineKeys([{ ts: 'a' }, ...some, { ts: 'd' }]);
		expect(more.slice(1, 3)).toEqual(lineKeys(some));
	});
});

describe('deploymentTitle', () => {
	const numberOf = (id: string) => (id === 'd0' ? 2 : null);
	it('prefers the commit message', () => {
		const title = deploymentTitle(
			deployment({ git: { message: 'Fix cart total', sha: null, branch: null } }),
			numberOf
		);
		expect(title).toBe('Fix cart total');
	});
	it('names the deployment a rollback went back to', () => {
		const rolled = deployment({
			source: { type: 'deployment', deployment_id: 'd0', kind: 'rollback' },
			git: { message: 'Fix cart total', sha: null, branch: null }
		});
		expect(deploymentTitle(rolled, numberOf)).toContain('#2');
	});
	it('still says something when the target is not loaded', () => {
		const rolled = deployment({
			source: { type: 'deployment', deployment_id: 'gone', kind: 'rollback' }
		});
		expect(deploymentTitle(rolled, numberOf)).toContain('#?');
	});
	it('falls back to where the images came from', () => {
		expect(deploymentTitle(deployment({ source: { type: 'upload' } }), numberOf)).not.toBe('');
	});
});

describe('units', () => {
	it('writes idle time the way people say it', () => {
		overwriteGetLocale(() => 'en');
		expect(idleDuration(300)).toBe('5 min');
		expect(idleDuration(3600)).toBe('1 h');
		expect(idleDuration(45)).toBe('45 s');
	});
	it('writes idle time in Indonesian units too', () => {
		overwriteGetLocale(() => 'id');
		expect(idleDuration(300)).toBe('5 menit');
		expect(idleDuration(3600)).toBe('1 jam');
		expect(idleDuration(45)).toBe('45 dtk');
	});
	it('shortens a commit to seven characters', () => {
		expect(shortSha('a41c9e07d2b6f1385c0e9a7b4d2f6c81e3905b7a')).toBe('a41c9e0');
		expect(shortSha(null)).toBeNull();
	});
	it('adds memory over instances and reports nothing for a sleeping service', () => {
		const instance = (memory: number | null) => ({
			id: 'i',
			deployment_id: 'd1',
			state: 'running' as const,
			healthy: true,
			restarts: 0,
			started_at: null,
			memory_bytes: memory
		});
		const runtime = { instances: [instance(100), instance(50), instance(null)] } as ServiceRuntime;
		expect(memoryUsed(runtime)).toBe(150);
		expect(memoryUsed({ instances: [] } as unknown as ServiceRuntime)).toBeNull();
	});
	it('knows what a service may take: its size, or what its compose file says', () => {
		const runtime = (resources: Partial<ServiceRuntime['resources']>, instances = 1) =>
			({
				resources: { cpu_millis: 250, memory_bytes: 256, ...resources },
				instances: Array.from({ length: instances })
			}) as unknown as ServiceRuntime;
		expect(memoryLimit(runtime({}, 2))).toBe(512);
		expect(memoryLimit(runtime({}, 0))).toBe(256);
		expect(memoryLimit(runtime({ memory_max_bytes: 1000 }, 2))).toBe(2000);
		expect(memoryLimit(runtime({ memory_max_bytes: null }))).toBeNull();
		expect(ofComposeFile(runtime({}))).toBe(false);
		expect(ofComposeFile(runtime({ memory_max_bytes: null }))).toBe(true);
	});
	it("has nothing to scale for an app's database on its disk", () => {
		const service = (kind: ServiceRuntime['kind'], max_replicas: number, app = true) => ({
			kind,
			max_replicas,
			resources: {
				cpu_millis: 250,
				memory_bytes: 256,
				...(app ? { memory_max_bytes: null } : {})
			}
		});
		expect(canScale(service('worker', 1))).toBe(false);
		expect(canScale(service('worker', 10))).toBe(true);
		// The page itself may sleep when nobody visits it.
		expect(canScale(service('web', 1))).toBe(true);
		expect(canScale(service('worker', 1, false))).toBe(true);
	});
	it('calls a service done that has ended as it should', () => {
		overwriteGetLocale(() => 'en');
		expect(serviceStatusView({ status: 'stopped' }).label).toBe('Stopped');
		expect(serviceStatusView({ status: 'stopped', ended: false }).label).toBe('Stopped');
		const done = { status: 'stopped', ended: true } as const;
		expect(serviceStatusView(done)).toEqual({ label: 'Done', tone: 'neutral' });
		const resources = { cpu_millis: 250, memory_bytes: 256 };
		expect(canScale({ ...done, kind: 'worker', max_replicas: 10, resources })).toBe(false);
	});
});

describe('a custom domain and its certificate', () => {
	const checked = '2026-12-14T10:00:00.000Z';
	const domain = (status: Domain['status'], reason: Domain['status_message'] = null) =>
		({ kind: 'custom', status, status_message: reason, checked_at: checked }) as Domain;
	const at = (minutes: number) => Date.parse(checked) + minutes * 60_000;

	it('tells a refusal by the certificate authority from a DNS problem', () => {
		expect(refusedByCa(domain('failed', 'acme_failed'))).toBe(true);
		expect(refusedByCa(domain('failed', 'caa_forbids'))).toBe(true);
		expect(refusedByCa(domain('failed', 'dns_mismatch'))).toBe(false);
		expect(refusedByCa(domain('issuing'))).toBe(false);
	});

	it('names when a refused domain can be tried again: an hour after its last check', () => {
		expect(retryAt(domain('failed', 'caa_forbids'), at(10))).toBe('2026-12-14T11:00:00.000Z');
		expect(retryAt(domain('failed', 'caa_forbids'), at(60))).toBeNull();
		expect(retryAt(domain('failed', 'verification_timeout'), at(10))).toBeNull();
	});

	it('shows the DNS records only while they are what is missing', () => {
		expect(needsRecords(domain('pending_verification'))).toBe(true);
		expect(needsRecords(domain('pending_dns'))).toBe(true);
		expect(needsRecords(domain('failed', 'dns_mismatch'))).toBe(true);
		expect(needsRecords(domain('issuing'))).toBe(false);
		expect(needsRecords(domain('failed', 'acme_failed'))).toBe(false);
		expect(needsRecords(domain('active'))).toBe(false);
	});
});
