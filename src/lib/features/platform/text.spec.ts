import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { proposedCurrency } from './api';
import { lineText, priceText, quantityText } from './text';

describe('platform billing text', () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('proposes Rupiah in Indonesia and US dollars elsewhere', () => {
		expect(proposedCurrency(['id-ID', 'en'], 'Europe/Berlin')).toBe('IDR');
		expect(proposedCurrency(['en-ID'], 'Europe/Berlin')).toBe('IDR');
		expect(proposedCurrency(['id'], 'America/New_York')).toBe('IDR');
		expect(proposedCurrency(['en-US'], 'Asia/Makassar')).toBe('IDR');
		expect(proposedCurrency(['en-US', 'de'], 'Asia/Singapore')).toBe('USD');
		expect(proposedCurrency([], 'UTC')).toBe('USD');
	});

	it('says what a plan costs', () => {
		const prices = (IDR: number, USD: number) => ({ IDR, USD });
		expect(priceText({ plan: 'free', prices: prices(0, 0), price_per: 'workspace' })).toBe('Free');
		const pro = { plan: 'pro', prices: prices(60_000, 2_000), price_per: 'workspace' } as const;
		expect(priceText(pro)).toMatch(/^Rp\s?60,000 per month for the workspace$/);
		// In the currency asked for, or the one the plan was read in; whole dollars without cents.
		expect(priceText(pro, 'USD')).toBe('$20 per month for the workspace');
		expect(priceText({ ...pro, currency: 'USD' })).toBe('$20 per month for the workspace');
		expect(priceText({ ...pro, prices: prices(300_000, 0), price_per: 'project' })).toMatch(
			/^Rp\s?300,000 per project per month$/
		);
		expect(priceText({ plan: 'enterprise', prices: prices(0, 0), price_per: 'workspace' })).toBe(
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
