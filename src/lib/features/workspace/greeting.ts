import type { Locale } from '#lib/paraglide/runtime.js';

export type Daypart = 'morning' | 'afternoon' | 'evening' | 'night';

/**
 * The part of the day a greeting names, in the person's own clock. Indonesian has four (pagi
 * until 11, siang until 15, sore until 18, then malam); English says morning until noon,
 * afternoon until six, and evening after that (its `night` is "Good evening" too).
 */
export function daypart(hour: number, locale: Locale): Daypart {
	if (locale === 'id') {
		if (hour >= 4 && hour < 11) return 'morning';
		if (hour >= 11 && hour < 15) return 'afternoon';
		if (hour >= 15 && hour < 18) return 'evening';
		return 'night';
	}
	if (hour >= 4 && hour < 12) return 'morning';
	if (hour >= 12 && hour < 18) return 'afternoon';
	return 'night';
}

/** The name a greeting uses: the first word of the account's name. */
export function firstName(name: string): string {
	return name.trim().split(/\s+/)[0] ?? '';
}
