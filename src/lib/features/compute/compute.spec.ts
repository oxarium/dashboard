import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { describe, expect, it } from 'vitest';
import type { Deployment, ServiceRuntime } from './api';
import { CANCELLABLE, IN_FLIGHT } from './api';
import { deploymentTitle, idleDuration, memoryUsed, shortSha, stageIndex, STAGES } from './status';

const deployment = (over: Partial<Deployment>): Deployment => ({
	id: 'd1',
	number: 3,
	project_id: 'p',
	environment_id: 'e',
	status: 'ready',
	status_message: null,
	status_detail: null,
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
	it('has no stage once a deployment ended without becoming ready', () => {
		for (const status of ['failed', 'canceled', 'superseded'] as const)
			expect(stageIndex(status)).toBe(-1);
	});
	it('never offers cancel once migrations started', () => {
		for (const status of ['migrating', 'releasing', 'ready', 'failed'] as const)
			expect(CANCELLABLE.has(status)).toBe(false);
		// Waiting for approval is not moving (no polling), but can still be cancelled.
		expect(CANCELLABLE.has('awaiting_approval')).toBe(true);
		expect(IN_FLIGHT.has('awaiting_approval')).toBe(false);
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
});
