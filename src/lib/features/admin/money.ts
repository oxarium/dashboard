import { money } from '#lib/i18n/format.js';

/** A platform amount in minor units of its currency (IDR has none, USD has cents). */
export const amountText = (minor: number, currency: string): string =>
	money(currency === 'USD' ? minor / 100 : minor, currency);
