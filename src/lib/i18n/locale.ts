import { getLocale, locales, setLocale, type Locale } from '#lib/paraglide/runtime.js';

export const LANGUAGES: { locale: Locale; label: string }[] = [
	{ locale: 'id', label: 'Bahasa Indonesia' },
	{ locale: 'en', label: 'English' }
];

/** Switches language. Paraglide reloads the document so every string updates consistently. */
export function changeLanguage(locale: Locale): void {
	if (locale === getLocale() || !locales.includes(locale)) return;
	void setLocale(locale);
}

export { getLocale };
