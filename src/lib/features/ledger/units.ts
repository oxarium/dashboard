import { tag } from '#lib/i18n/format.js';

/**
 * A ledger amount for people: stored as an integer of the smallest step, shown with the
 * ledger's decimal places and its unit ("1,250 credits", "12.50 USD").
 */
export function ledgerAmount(
	amount: number,
	ledger: { scale: number; unit: string },
	locale = tag()
): string {
	const value = amount / 10 ** ledger.scale;
	const number = new Intl.NumberFormat(locale, {
		minimumFractionDigits: ledger.scale,
		maximumFractionDigits: ledger.scale
	}).format(value);
	return `${number} ${ledger.unit}`;
}

/**
 * What a person typed ("12,5", "1.250") as an integer of the smallest step, or null. Separators
 * are read by position: the last `.` or `,` followed by at most `scale` digits is the decimal
 * mark; the others group thousands.
 */
export function parseLedgerAmount(text: string, scale: number): number | null {
	const raw = text.trim().replace(/\s/g, '');
	if (!/^\d(?:[\d.,]*\d)?$/.test(raw)) return null;
	const mark = Math.max(raw.lastIndexOf('.'), raw.lastIndexOf(','));
	const decimals = mark === -1 ? '' : raw.slice(mark + 1);
	const fractional = scale > 0 && mark !== -1 && decimals.length <= scale && decimals.length !== 3;
	const whole = (fractional ? raw.slice(0, mark) : raw).replace(/[.,]/g, '');
	const fraction = fractional ? decimals.padEnd(scale, '0') : '0'.repeat(scale);
	if (whole.length > 12) return null;
	const value = Number(whole + fraction);
	return Number.isSafeInteger(value) ? value : null;
}

/** The most one entry may move, in the smallest step (the server's limit). */
export const MAX_LEDGER_AMOUNT = 999_999_999_999;

/**
 * The lowest balance a ledger allows, or null when it has none: a ledger made through the API
 * with negative balances and no floor carries the server's "no floor" value (the smallest 64-bit
 * integer), which is not a number to show or to compare with.
 */
export function ledgerFloor(ledger: {
	allow_negative: boolean;
	min_balance: number;
}): number | null {
	if (!ledger.allow_negative) return 0;
	return ledger.min_balance < -Number.MAX_SAFE_INTEGER ? null : ledger.min_balance;
}
