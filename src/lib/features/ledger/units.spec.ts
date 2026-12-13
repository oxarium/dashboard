import { describe, expect, it } from 'vitest';
import { ledgerAmount, ledgerFloor, parseLedgerAmount } from './units';

describe('ledgerAmount', () => {
	it('shows the smallest step with the decimal places and the unit of the ledger', () => {
		expect(ledgerAmount(1250, { scale: 0, unit: 'credits' }, 'en-US')).toBe('1,250 credits');
		expect(ledgerAmount(1250, { scale: 2, unit: 'USD' }, 'en-US')).toBe('12.50 USD');
		expect(ledgerAmount(-500, { scale: 0, unit: 'points' }, 'id-ID')).toBe('-500 points');
		expect(ledgerAmount(1_500_000, { scale: 0, unit: 'IDR' }, 'id-ID')).toBe('1.500.000 IDR');
	});
});

describe('parseLedgerAmount', () => {
	it('reads whole amounts with or without grouping', () => {
		expect(parseLedgerAmount('1250', 0)).toBe(1250);
		expect(parseLedgerAmount('1.250', 0)).toBe(1250);
		expect(parseLedgerAmount(' 1,250,000 ', 0)).toBe(1_250_000);
	});
	it('reads decimals up to the scale, with either mark', () => {
		expect(parseLedgerAmount('12.5', 2)).toBe(1250);
		expect(parseLedgerAmount('12,50', 2)).toBe(1250);
		expect(parseLedgerAmount('12', 2)).toBe(1200);
		expect(parseLedgerAmount('1.250,75', 2)).toBe(125075);
		// Three digits after the mark is a thousands group, not a fraction.
		expect(parseLedgerAmount('1.250', 2)).toBe(125000);
	});
	it('rejects what is not an amount', () => {
		for (const bad of ['', 'abc', '-5', '1e6', '12.5.', '.5', '12345678901234'])
			expect(parseLedgerAmount(bad, 0)).toBeNull();
	});
});

describe('ledgerFloor', () => {
	it('is 0 when negative balances are off', () => {
		expect(ledgerFloor({ allow_negative: false, min_balance: -500 })).toBe(0);
	});
	it('is the floor when one is set', () => {
		expect(ledgerFloor({ allow_negative: true, min_balance: -500 })).toBe(-500);
	});
	it("is null for the server's no-floor value", () => {
		// i64::MIN arrives as a JSON number that rounds to -2^63.
		expect(ledgerFloor({ allow_negative: true, min_balance: -9223372036854775808 })).toBeNull();
	});
});
