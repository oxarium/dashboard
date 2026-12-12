import { withLocale } from '#lib/i18n/test-locale.js';
import { describe, expect, it } from 'vitest';
import { lastDays, parseAmount, PAYMENT_STATUSES, paymentStatusView, priceLabel } from './labels';

describe('parseAmount', () => {
	it('reads an amount the way people type it', () => {
		expect(parseAmount('99000')).toBe(99000);
		expect(parseAmount('99.000')).toBe(99000);
		expect(parseAmount(' 1,250,000 ')).toBe(1_250_000);
	});
	it('rejects anything that is not a whole amount', () => {
		for (const bad of ['', 'abc', '-5000', '99k', '1e6', 'Rp 99.000', '1234567890123'])
			expect(parseAmount(bad)).toBeNull();
	});
});

describe('priceLabel', () => {
	it('adds the period for a subscription only', () => {
		withLocale('en', () => {
			const base = { amount: 99_000, currency: 'IDR' };
			expect(priceLabel({ ...base, interval: 'month' })).toMatch(/99,000 \/ month$/);
			expect(priceLabel({ ...base, interval: 'year' })).toMatch(/99,000 \/ year$/);
			expect(priceLabel({ ...base, interval: null })).toMatch(/99,000$/);
		});
	});
});

describe('lastDays', () => {
	it('ends today and goes back one day at a time, oldest first', () => {
		const now = Date.parse('2026-12-12T08:00:00Z');
		const days = lastDays(30, now);
		expect(days).toHaveLength(30);
		expect(days.at(-1)).toBe('2026-12-12T08:00:00.000Z');
		expect(days[0]).toBe('2026-11-13T08:00:00.000Z');
		expect(lastDays(0, now)).toEqual([]);
	});
});

describe('payment status', () => {
	it('puts what needs a decision first in the filter', () => {
		expect(PAYMENT_STATUSES[0]).toBe('awaiting_review');
	});
	it('never marks an unfinished payment as good', () => {
		withLocale('en', () => {
			expect(paymentStatusView('paid').tone).toBe('success');
			for (const status of ['pending', 'awaiting_review', 'expired', 'refunded'] as const)
				expect(paymentStatusView(status).tone).not.toBe('success');
		});
	});
});
