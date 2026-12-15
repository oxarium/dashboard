/**
 * A platform checkout as the manual provider makes it (platform-billing.md "Currencies": bank
 * transfer reviewed by an operator, for both currencies): the amount in the workspace's
 * currency, where to transfer it, and the unique code that tells one transfer from another.
 */
import type {
	Currency,
	ManualTransfer,
	PlatformCheckout,
	PlatformPlanName
} from '#lib/features/platform/api.js';
import { randomToken } from './db';

const HOUR = 3_600_000;
export const CHECKOUT_ORIGIN = 'https://pay.oxarium.app';

/** Sample accounts: nothing real is behind them. */
const ACCOUNTS: Record<
	Currency,
	Pick<ManualTransfer, 'bank' | 'account_number' | 'account_holder'>
> = {
	IDR: { bank: 'BCA', account_number: '000 123 4567', account_holder: 'Oxarium (sample account)' },
	USD: {
		bank: 'Wise (USD)',
		account_number: '0000 1234 5678',
		account_holder: 'Oxarium (sample account)'
	}
};

/** billing.md: a unique code of 1–999 on top of the amount; in cents it stays under a dollar. */
const uniqueCode = (currency: Currency) =>
	1 + Math.floor(Math.random() * (currency === 'USD' ? 99 : 999));

export function newCheckout(
	purpose: PlatformCheckout['purpose'],
	plan: PlatformPlanName,
	amount: number,
	currency: Currency,
	at = Date.now()
): PlatformCheckout {
	const code = uniqueCode(currency);
	return {
		purpose,
		plan,
		checkout_url: `${CHECKOUT_ORIGIN}/pay/${randomToken(16)}`,
		amount,
		currency,
		// The deprecated copy, present only while the currency is IDR.
		...(currency === 'IDR' ? { amount_idr: amount } : {}),
		expires_at: new Date(at + 24 * HOUR).toISOString(),
		manual: {
			...ACCOUNTS[currency],
			unique_code: code,
			transfer_amount: amount + code,
			status: 'pending',
			proof_name: null,
			proof_at: null
		}
	};
}
