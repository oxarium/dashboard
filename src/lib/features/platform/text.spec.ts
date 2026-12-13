import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { lineText, priceText, quantityText } from './text';

describe('platform billing text', () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('says what a plan costs', () => {
		expect(priceText({ plan: 'free', price_idr: 0, price_per: 'workspace' })).toBe('Free');
		expect(priceText({ plan: 'pro', price_idr: 300_000, price_per: 'project' })).toMatch(
			/^Rp\s?300,000 per project per month$/
		);
		expect(priceText({ plan: 'enterprise', price_idr: 0, price_per: 'workspace' })).toBe(
			'By contract'
		);
	});

	it('writes quantities in their unit', () => {
		expect(quantityText('gib_hours', 12.5)).toBe('12.5 GiB-hours');
		expect(quantityText('gib', 0.1234)).toBe('0.123 GiB');
		expect(quantityText('events', 1204.4)).toBe('1,204 events');
	});

	it('words invoice lines in the reader’s language', () => {
		expect(
			lineText({
				kind: 'usage',
				meter: 'egress',
				description: 'egress above the included 100',
				quantity: 2,
				unit_price: 1500,
				amount_idr: 3000
			})
		).toMatch(/^Egress above the included amount: 2 GiB × Rp\s?1,500$/);
		expect(
			lineText({
				kind: 'fee',
				description: 'payment fee',
				quantity: 1_000_000,
				unit_price: 0.007,
				amount_idr: 7000
			})
		).toMatch(/^Payment fee, 0\.7 % of Rp\s?1,000,000$/);
	});
});
