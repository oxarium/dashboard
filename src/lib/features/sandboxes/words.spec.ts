import { describe, expect, it } from 'vitest';
import { imageName, labelsOf, mayEnter, moreTimes, sandboxView } from './words';

const MIN = 60_000;
const at = (ms: number) => new Date(ms).toISOString();

describe('a sandbox', () => {
	it("is called as its image, without Docker's registry and the digest", () => {
		expect(imageName('docker.io/library/python:3.14-slim')).toBe('python:3.14-slim');
		expect(imageName('docker.io/bitnami/redis:8')).toBe('bitnami/redis:8');
		expect(imageName(`ghcr.io/oxarium/sandbox:0.4.0@sha256:${'0f'.repeat(32)}`)).toBe(
			'ghcr.io/oxarium/sandbox:0.4.0'
		);
	});

	it('says how it is, and why it is over', () => {
		expect(sandboxView({ state: 'running', end: null }).tone).toBe('success');
		expect(sandboxView({ state: 'ended', end: 'time_over' }).tone).toBe('neutral');
		expect(sandboxView({ state: 'ended', end: 'out_of_memory' }).tone).toBe('danger');
		// A word that a later server may have.
		expect(sandboxView({ state: 'ended', end: 'moved' as 'ended' }).label).not.toBe('');
	});

	it('shows its labels in the order of their names', () => {
		expect(labelsOf({ labels: { user: '42', task: 'totals', kept: '' } })).toEqual([
			'kept',
			'task: totals',
			'user: 42'
		]);
	});
});

describe('more time', () => {
	const now = Date.parse('2027-01-04T10:00:00Z');
	const living = (startedMinutesAgo: number, endsInMinutes: number) => ({
		state: 'running' as const,
		started_at: at(now - startedMinutesAgo * MIN),
		ends_at: at(now + endsInMinutes * MIN)
	});

	const offered = (...living_: [number, number]) =>
		moreTimes(living(...living_), now).map((one) => [one.seconds, one.longest]);

	it('offers only what ends later than now', () => {
		expect(offered(1, 12)).toEqual([
			[900, false],
			[3600, false],
			[4 * 3600, false],
			[24 * 3600, true]
		]);
		expect(offered(1, 59.5)).toEqual([
			[4 * 3600, false],
			[24 * 3600, true]
		]);
	});

	it('goes no further than a day after the start, and says that once', () => {
		// Two hours are left of its day: an hour, then all of what is left.
		expect(offered(22 * 60, 10)).toEqual([
			[900, false],
			[3600, false],
			[4 * 3600, true]
		]);
		expect(offered(22 * 60, 120)).toEqual([]);
	});

	it('has nothing for one that starts or is over', () => {
		expect(moreTimes({ state: 'starting', started_at: null, ends_at: null }, now)).toEqual([]);
		expect(moreTimes({ ...living(1, 14), state: 'ended' }, now)).toEqual([]);
	});
});

describe('going into one', () => {
	const mine = { created_by: { type: 'account' as const, id: 'me', name: 'Sari' } };
	const agents = { created_by: { type: 'token' as const, id: 'token', name: 'Claude Code' } };
	const may = (sandbox: typeof mine | typeof agents, role: 'viewer' | 'developer' | 'admin') => ({
		preview: mayEnter(sandbox, { accountId: 'me', role, production: false }),
		production: mayEnter(sandbox, { accountId: 'me', role, production: true })
	});

	it('is for developers, and in production for whoever made it and for admins', () => {
		expect(may(mine, 'developer')).toEqual({ preview: true, production: true });
		expect(may(agents, 'developer')).toEqual({ preview: true, production: false });
		expect(may(agents, 'admin')).toEqual({ preview: true, production: true });
		expect(may(agents, 'viewer')).toEqual({ preview: false, production: false });
	});
});
