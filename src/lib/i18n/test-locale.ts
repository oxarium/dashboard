import { baseLocale, overwriteGetLocale, type Locale } from '#lib/paraglide/runtime.js';

/** Runs `fn` with Paraglide pinned to `locale` (tests only). */
export function withLocale<T>(locale: Locale, fn: () => T): T {
	overwriteGetLocale(() => locale);
	try {
		return fn();
	} finally {
		overwriteGetLocale(() => baseLocale);
	}
}
