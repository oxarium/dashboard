import { describe, expect, it } from 'vitest';
import { sceneFor } from './art.js';

describe('sceneFor', () => {
	it('gives each area of the console its own scene', () => {
		expect(sceneFor('/w/acme')).toBe('temple');
		expect(sceneFor('/w/acme/members')).toBe('temple');
		expect(sceneFor('/account/security')).toBe('temple');
		expect(sceneFor('/w/acme/p/p1')).toBe('terraces');
		expect(sceneFor('/w/acme/p/p1/env/production/compute')).toBe('terraces');
		expect(sceneFor('/w/acme/p/p1/analytics/funnels')).toBe('lake');
		expect(sceneFor('/servers/analytics')).toBe('lake');
		expect(sceneFor('/w/acme/billing')).toBe('harbour');
		expect(sceneFor('/w/acme/usage')).toBe('harbour');
		expect(sceneFor('/w/acme/p/p1/billing/plans')).toBe('harbour');
		expect(sceneFor('/admin/invoices')).toBe('harbour');
		expect(sceneFor('/admin/users')).toBe('volcano');
		expect(sceneFor('/servers/nodes/n1')).toBe('volcano');
	});

	it('reads a word as an area only when it is a whole path segment', () => {
		expect(sceneFor('/w/planners')).toBe('temple');
		expect(sceneFor('/w/plan')).toBe('temple');
		expect(sceneFor('/w/acme/p/analytics')).toBe('terraces');
		expect(sceneFor('/w/acme/p/usage-tracker')).toBe('terraces');
	});
});
