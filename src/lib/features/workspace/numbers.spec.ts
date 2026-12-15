import { describe, expect, it } from 'vitest';
import { projectFigures, revenueAsOf, workspaceFigures, type WorkspaceSummary } from './numbers.js';

const base: WorkspaceSummary = { projects: 2, members: 3, pending_approvals: 0, active_tokens: 1 };
const NOW = Date.parse('2026-12-15T12:00:00Z');
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();

describe('workspaceFigures', () => {
	it('is empty for a server from before the numbers', () => {
		expect(workspaceFigures(base)).toEqual([]);
	});

	it('leaves out a part the instance lacks and a count of zero', () => {
		expect(
			workspaceFigures({
				...base,
				users: null,
				revenue: null,
				traffic: { visitors: 0, pageviews: 0 }
			})
		).toEqual([]);
	});

	it('says users, each currency with revenue, and visitors, in that order', () => {
		expect(
			workspaceFigures({
				...base,
				users: { total: 1204, new: 12, active: 300 },
				revenue: [
					{ currency: 'IDR', amount: 12_400_000, previous: 9_000_000 },
					{ currency: 'USD', amount: 0, previous: 500 },
					{ currency: 'SGD', amount: -200, previous: 0 }
				],
				traffic: { visitors: 812, pageviews: 2000 }
			})
		).toEqual([
			{ of: 'users', value: 1204 },
			{ of: 'revenue', value: 12_400_000, currency: 'IDR' },
			{ of: 'visitors', value: 812 }
		]);
	});
});

describe('projectFigures', () => {
	it('is empty for a project the summary does not list', () => {
		expect(projectFigures(undefined)).toEqual([]);
	});

	it('leaves out what is not counted', () => {
		expect(
			projectFigures({
				project_id: 'p',
				name: 'Checkout',
				users: 40,
				revenue: null,
				currency: null,
				visitors: 0,
				pageviews: 0,
				firing_alerts: 0
			})
		).toEqual([{ of: 'users', value: 40 }]);
	});
});

describe('revenueAsOf', () => {
	const paid: WorkspaceSummary = {
		...base,
		revenue: [{ currency: 'IDR', amount: 5000, previous: 0 }]
	};

	it('says nothing while the revenue keeps up', () => {
		expect(revenueAsOf({ ...paid, as_of: hoursAgo(1) }, NOW)).toBeNull();
	});

	it('says when it was counted once that is over two hours ago', () => {
		expect(revenueAsOf({ ...paid, as_of: hoursAgo(5) }, NOW)).toBe(hoursAgo(5));
	});

	it('says nothing when no revenue is shown or it was never metered', () => {
		expect(revenueAsOf({ ...base, as_of: hoursAgo(5) }, NOW)).toBeNull();
		expect(revenueAsOf(paid, NOW)).toBeNull();
	});
});
