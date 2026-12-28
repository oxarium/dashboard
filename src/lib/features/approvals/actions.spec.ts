import { describe, expect, it } from 'vitest';
import type { Approval } from '#lib/api/types.js';
import { hasMore } from './actions';

const says = (action: string, detail: string | null) =>
	hasMore({ action, resource: { detail } } as unknown as Approval);

describe('approvals', () => {
	it('fetch what a list has only the beginning of', () => {
		expect(says('service.exec', 'web in production: ls')).toBe(true);
		expect(says('database.query', 'SELECT 1')).toBe(true);
		const part =
			'[the first 240 of 331 characters] Deployment #5 to production: runs `bin/migrate`';
		expect(says('deployment.release', part)).toBe(true);
		expect(says('deployment.release', 'Deployment #5 to production: web sha256:0a1b')).toBe(false);
		expect(says('deployment.release', null)).toBe(false);
		expect(says('service.update', part)).toBe(false);
	});
});
