import { describe, expect, it } from 'vitest';
import { isUnheard, listensElsewhere } from './other-port';

describe('an app with a port of its own', () => {
	const failed = (detail: string | null) =>
		listensElsewhere({ status: 'failed', status_detail: detail });

	it('is told apart from others that do not start', () => {
		expect(
			failed('service `web`: not ready within 60s: nothing listens on port 8080, but on 3000')
		).toEqual({ service: 'web', port: 3000 });
		expect(
			failed('service `web` was not ready within 60s: nothing listens on port 8080')
		).toBeNull();
		expect(failed('service `web`: exited with code 1 (5 failures in 10 minutes)')).toBeNull();
		expect(failed(null)).toBeNull();
	});

	it('is for its owner to decide when there are several', () => {
		expect(
			failed(
				'service `web`: not ready within 60s: nothing listens on port 80, but on 3000 and 9000'
			)
		).toBeNull();
	});

	it('has its place in the settings, also when it listens on none', () => {
		const detail = 'service `web` was not ready within 60s: nothing listens on port 8080';
		expect(isUnheard({ status_detail: detail })).toBe(true);
		expect(isUnheard({ status_detail: 'service `web`: exited with code 1' })).toBe(false);
		expect(isUnheard({ status_detail: null })).toBe(false);
	});

	it('is nothing while another try is under way', () => {
		const detail = 'service `web`: not ready within 60s: nothing listens on port 8080, but on 3000';
		expect(listensElsewhere({ status: 'building', status_detail: detail })).toBeNull();
	});
});
