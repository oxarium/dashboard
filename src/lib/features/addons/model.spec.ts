import { describe, expect, it } from 'vitest';
import type { AppSummary } from '#lib/features/apps/api.js';
import type { Addon } from './api';
import { addable, emptyKeys, isHidden, named, otherTitle, stateOf } from './model';

const app = (name: string, gives: string[]): AppSummary => ({
	slug: name.toLowerCase(),
	name,
	description: '',
	category: 'database',
	tags: [],
	memory_mb: 20,
	managed: [],
	gives,
	alone: gives.length === 0,
	logo_url: '',
	revision: '1',
	translations: {}
});
const at = '2026-12-26T00:00:00Z';
const newest = (status: NonNullable<Addon['latest_deployment']>['status']) => ({
	id: 'd1',
	number: 1,
	status,
	status_message: null,
	created_at: at,
	git_sha: null,
	git_message: null
});

describe('add-ons', () => {
	it('offers what gives something, the usual ones first', () => {
		const all = [
			app('WordPress', []),
			app('Valkey', ['REDIS_URL']),
			app('MySQL', ['MYSQL_URL']),
			app('ClickHouse', ['CLICKHOUSE_URL']),
			app('Redis', ['REDIS_URL'])
		];
		expect(addable(all).map((one) => one.name)).toEqual(['Redis', 'MySQL', 'ClickHouse', 'Valkey']);
	});

	it('is as the worst of its services', () => {
		const live = { deployment_id: 'd1', latest_deployment: null };
		expect(stateOf(live, undefined)).toBeNull();
		expect(stateOf(live, [{ status: 'running' }])).toBe('running');
		expect(stateOf(live, [{ status: 'running' }, { status: 'degraded' }])).toBe('degraded');
		expect(stateOf(live, [{ status: 'starting' }, { status: 'failed' }])).toBe('failed');
	});

	it('is starting until something of it serves, unless that failed', () => {
		const begun = { deployment_id: null, latest_deployment: newest('releasing') };
		expect(stateOf(begun, [])).toBe('starting');
		expect(stateOf({ ...begun, latest_deployment: null }, undefined)).toBe('starting');
		expect(stateOf({ ...begun, latest_deployment: newest('failed') }, [])).toBe('failed');
	});

	it('says its title only where the name does not', () => {
		expect(otherTitle({ name: 'redis', title: 'Redis' })).toBeNull();
		expect(otherTitle({ name: 'cache', title: 'Redis' })).toBe('Redis');
	});

	it('finds the one that is there before one that was removed', () => {
		const one = (id: string, removed_at: string | null) =>
			({ id, name: 'redis', removed_at }) as Addon;
		expect(named([one('old', at), one('new', null)], 'redis')?.id).toBe('new');
		expect(named([one('old', at)], 'redis')?.id).toBe('old');
		expect(named([one('old', at)], 'mysql')).toBeUndefined();
	});

	it('knows a hidden password and a name that is missing', () => {
		expect(isHidden('redis://default:••••••••@redis:6379')).toBe(true);
		expect(isHidden('redis')).toBe(false);
		expect(Object.keys(emptyKeys({ REDIS_URL: ' ', OTHER: 'X' }))).toEqual(['variables.REDIS_URL']);
	});
});
