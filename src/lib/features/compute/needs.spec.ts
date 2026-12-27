import { describe, expect, it } from 'vitest';
import { lacking, newestNeeds, type DeploymentNeeds } from './needs';

const needs = (more: Partial<DeploymentNeeds> = {}): DeploymentNeeds => ({
	made: [],
	database: null,
	disks: [],
	addons: [],
	variables: [],
	address: [],
	build: [],
	...more
});
const deployment = (
	status: 'ready' | 'failed' | 'building',
	wants: DeploymentNeeds | null = null,
	type: 'git' | 'deployment' = 'git'
) => ({ status, needs: wants, source: { type } }) as Parameters<typeof newestNeeds>[0][number];

describe('what a repository needs', () => {
	const redis = needs({ addons: [{ slug: 'redis', variables: { REDIS_HOST: 'host' } }] });

	it('is what the newest build has read', () => {
		expect(newestNeeds([])).toBeNull();
		expect(newestNeeds([deployment('building'), deployment('ready', redis)])).toBe(redis);
		// Failed after it was built, and a rollback in between.
		expect(newestNeeds([deployment('failed', redis), deployment('ready')])).toBe(redis);
		expect(newestNeeds([deployment('ready', null, 'deployment'), deployment('ready', redis)])).toBe(
			redis
		);
	});

	it('is nothing once newer code runs without it', () => {
		expect(newestNeeds([deployment('ready'), deployment('ready', redis)])).toBeNull();
	});

	it('is not what a failed build missed', () => {
		const missed = needs({ build: ['STRIPE_SECRET_KEY'] });
		expect(newestNeeds([deployment('failed', missed), deployment('ready', redis)])).toBe(redis);
	});

	it('lacks an add-on until a variable leads to one', () => {
		const wants = needs({
			addons: [
				{ slug: 'redis', variables: { REDIS_HOST: 'host', REDIS_PORT: 'port' } },
				{ slug: 'mongodb', variables: { MONGODB_URI: 'url' } }
			]
		});
		const names = (keys: string[]) =>
			lacking(
				wants,
				keys.map((key) => ({ key }))
			).addons.map((one) => one.name);
		expect(names([])).toEqual(['Redis', 'MongoDB']);
		expect(names(['REDIS_PORT'])).toEqual(['Redis', 'MongoDB']);
		expect(names(['REDIS_HOST', 'MONGODB_URI'])).toEqual([]);
		expect(lacking(null, [])).toEqual({ addons: [], variables: [] });
	});

	it('lacks the variables of the example that nobody has set', () => {
		const wants = needs({
			variables: [
				{ key: 'MAIL_HOST', example: 'smtp.example.com' },
				{ key: 'STRIPE_SECRET_KEY', example: '' }
			]
		});
		expect(lacking(wants, [{ key: 'MAIL_HOST' }]).variables).toEqual([
			{ key: 'STRIPE_SECRET_KEY', example: '' }
		]);
	});
});
