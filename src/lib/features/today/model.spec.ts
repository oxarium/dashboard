import type { Approval, ProjectSummary } from '#lib/api/types.js';
import { describe, expect, it } from 'vitest';
import { brokenPillars, needsOf, needTone, vitalState } from './model';

type Summary = Pick<ProjectSummary, 'compute' | 'database' | 'databases'>;
type Compute = NonNullable<ProjectSummary['compute']>;
type Database = NonNullable<ProjectSummary['database']>;

const compute = (over: Partial<Compute> = {}): Compute => ({
	services: 2,
	running: 2,
	sleeping: 0,
	failed: 0,
	active_deployment: null,
	latest_deployment: null,
	url: null,
	...over
});
const database = (status: string): Database =>
	({ id: 'd1', environment_id: 'e1', status, status_message: null }) as Database;
const summary = (over: Partial<Summary> = {}): Summary => ({
	compute: compute(),
	database: null,
	databases: [],
	...over
});
const deployment = (status: string) =>
	({
		id: 'dep1',
		number: 7,
		status,
		status_message: 'build_failed'
	}) as Compute['latest_deployment'];

describe('vitalState', () => {
	it('is alive while something runs', () => {
		expect(vitalState(summary())).toBe('alive');
		expect(vitalState(summary({ compute: null, database: database('ready') }))).toBe('alive');
	});

	it('is asleep, not broken, when everything rests', () => {
		expect(vitalState(summary({ compute: compute({ running: 0, sleeping: 2 }) }))).toBe('asleep');
		expect(vitalState(summary({ compute: null, database: database('sleeping') }))).toBe('asleep');
	});

	it('is broken as soon as one part is', () => {
		expect(vitalState(summary({ compute: compute({ failed: 1 }) }))).toBe('broken');
		expect(vitalState(summary({ database: database('failed') }))).toBe('broken');
		// An app that was live, and nothing of it is left.
		const gone = compute({
			running: 0,
			active_deployment: deployment('ready'),
			latest_deployment: deployment('failed')
		});
		expect(vitalState(summary({ compute: gone }))).toBe('broken');
	});

	it('is not deployed when its first deployment fails, and Compute has the mark', () => {
		const first = summary({
			compute: compute({ running: 0, latest_deployment: deployment('failed') }),
			database: database('ready')
		});
		expect(vitalState(first)).toBe('empty');
		expect(brokenPillars(first)).toEqual(['compute']);
		expect(vitalState({ ...first, database: database('failed') })).toBe('broken');
	});

	it('stays alive when a new deployment fails and the release before it still serves', () => {
		const failed = summary({ compute: compute({ latest_deployment: deployment('failed') }) });
		expect(vitalState(failed)).toBe('alive');
		expect(brokenPillars(failed)).toEqual([]);
		// The failed deployment still waits for a person.
		expect(needsOf({ summary: failed, approvals: [], awaitingReview: 0 })).toEqual([
			{ kind: 'deploy', id: 'deploy-dep1', number: 7, message: 'build_failed' }
		]);
		// Asleep is still serving: the next request wakes it.
		expect(
			vitalState(
				summary({
					compute: compute({ running: 0, sleeping: 2, latest_deployment: deployment('failed') })
				})
			)
		).toBe('asleep');
	});

	it('says deploying while a deployment moves, and empty when there is nothing', () => {
		expect(
			vitalState(summary({ compute: compute({ latest_deployment: deployment('building') }) }))
		).toBe('deploying');
		expect(vitalState(summary({ compute: compute({ services: 0, running: 0 }) }))).toBe('empty');
		// Its database answers, its app was never deployed.
		expect(
			vitalState(
				summary({ compute: compute({ services: 0, running: 0 }), database: database('ready') })
			)
		).toBe('empty');
	});
});

describe('needsOf', () => {
	const approval = (id: string, at: string) => ({ id, requested_at: at }) as Approval;

	it('lists what is broken before what waits, oldest request first', () => {
		const needs = needsOf({
			summary: summary({
				compute: compute({ failed: 1, latest_deployment: deployment('failed') }),
				database: database('failed')
			}),
			approvals: [approval('b', '2026-12-14T02:00:00Z'), approval('a', '2026-12-14T01:00:00Z')],
			awaitingReview: 3
		});
		expect(needs.map((need) => need.id)).toEqual([
			'database',
			'services',
			'deploy-dep1',
			'approval-a',
			'approval-b',
			'payments'
		]);
		expect(needs.map(needTone)).toEqual([
			'broken',
			'broken',
			'broken',
			'waiting',
			'waiting',
			'waiting'
		]);
	});

	it('is empty for a calm project', () => {
		expect(needsOf({ summary: summary(), approvals: [], awaitingReview: 0 })).toEqual([]);
		expect(brokenPillars(summary())).toEqual([]);
		expect(brokenPillars(undefined)).toEqual([]);
	});
});
