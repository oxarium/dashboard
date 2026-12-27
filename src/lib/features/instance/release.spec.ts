import { describe, expect, it } from 'vitest';
import { releaseNews, upgradeCommand, type InstanceRelease } from './release';

const release = (over: Partial<InstanceRelease> = {}): InstanceRelease => ({
	version: '0.1.1',
	newest: null,
	checked_at: '2026-12-27T04:00:00Z',
	can_upgrade: true,
	upgrade: null,
	...over
});
const newest = (version: string) => ({ version, notes_url: `https://example.com/v${version}` });
const upgrade = (version: string, state: 'running' | 'failed') => ({
	version,
	state,
	started_at: '2026-12-27T04:10:00Z',
	error: state === 'failed' ? 'release 0.1.2 is not healthy' : null
});

describe('releaseNews', () => {
	it('is silent while the newest release runs', () => {
		expect(releaseNews(release())).toBeNull();
		expect(releaseNews(release({ checked_at: null }))).toBeNull();
	});

	it('names a newer one, and the one that is on its way', () => {
		expect(releaseNews(release({ newest: newest('0.1.2') }))).toEqual({
			kind: 'newer',
			version: '0.1.2',
			error: null
		});
		expect(
			releaseNews(release({ newest: newest('0.1.2'), upgrade: upgrade('0.1.2', 'running') }))?.kind
		).toBe('running');
	});

	it('says why an upgrade did not work, until there is a release after it', () => {
		const failed = upgrade('0.1.2', 'failed');
		for (const seen of [newest('0.1.2'), null])
			expect(releaseNews(release({ newest: seen, upgrade: failed }))).toEqual({
				kind: 'failed',
				version: '0.1.2',
				error: 'release 0.1.2 is not healthy'
			});
		expect(releaseNews(release({ newest: newest('0.1.3'), upgrade: failed }))).toEqual({
			kind: 'newer',
			version: '0.1.3',
			error: null
		});
	});
});

it('gives the line of the guide for exactly that release', () => {
	expect(upgradeCommand('0.1.2')).toBe(
		'curl -fsSL https://github.com/oxarium/oxarium/releases/download/v0.1.2/install.sh | sudo sh -s -- upgrade --version 0.1.2'
	);
});
