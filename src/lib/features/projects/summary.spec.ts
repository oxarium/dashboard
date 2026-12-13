import { describe, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '#lib/api/types.js';
import { summaryMoving } from './summary';

vi.mock('$app/env/public', () => ({ PUBLIC_API_URL: 'https://api.example.com' }));

const base: ProjectSummary = {
	project_id: 'p',
	environment_id: 'e',
	database: null,
	databases: [],
	compute: null,
	auth: null,
	billing: null,
	analytics: null,
	approvals: { pending: 0 },
	last_activity: null
};
const deployment = (status: 'building' | 'failed' | 'awaiting_approval') => ({
	id: 'd',
	number: 4,
	status,
	status_message: null,
	created_at: '2026-12-12T00:00:00Z',
	git_sha: null,
	git_message: null
});
const compute = (latest: ReturnType<typeof deployment> | null): ProjectSummary['compute'] => ({
	services: 1,
	running: 1,
	sleeping: 0,
	failed: 0,
	active_deployment: null,
	latest_deployment: latest,
	url: null
});

describe('summaryMoving', () => {
	it('is quiet when nothing is in progress', () => {
		expect(summaryMoving(undefined)).toBe(false);
		expect(summaryMoving(base)).toBe(false);
		expect(summaryMoving({ ...base, compute: compute(deployment('failed')) })).toBe(false);
	});

	it('does not poll while a deployment waits for a person', () => {
		const summary = { ...base, compute: compute(deployment('awaiting_approval')) };
		expect(summaryMoving(summary)).toBe(false);
	});

	it('keeps asking while a deployment builds or a database settles', () => {
		expect(summaryMoving({ ...base, compute: compute(deployment('building')) })).toBe(true);
		const database = {
			id: 'db',
			environment_id: 'other',
			status: 'restoring',
			status_message: null,
			tier: 'free' as const,
			size_bytes: null,
			quota_bytes: 1
		};
		expect(summaryMoving({ ...base, databases: [database] })).toBe(true);
	});
});
