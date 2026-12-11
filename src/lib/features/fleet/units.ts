// Units for the Servers area. The API speaks millicores and bytes; people read cores and
// binary sizes (MiB/GiB), formatted for their locale (id: "1,5 GiB", en: "1.5 GiB").
import { getLocale } from '#lib/paraglide/runtime.js';

const BCP47: Record<string, string> = { id: 'id-ID', en: 'en-GB' };
const tag = () => BCP47[getLocale()] ?? 'id-ID';

const MIB = 1024 * 1024;

function number(value: number, locale: string, maximumFractionDigits: number): string {
	return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value);
}

/** Millicores as cores: 4000 → "4", 1500 → "1.5", 250 → "0.25". */
export function cores(millis: number, locale = tag()): string {
	return number(millis / 1000, locale, millis % 100 === 0 ? 1 : 2);
}

/** "1.5 / 4" (cores). */
export function coresOf(used: number, total: number, locale = tag()): string {
	return `${cores(used, locale)} / ${cores(total, locale)}`;
}

const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'] as const;

/** Binary size: 536870912 → "512 MiB", 1610612736 → "1.5 GiB". At most one decimal. */
export function bytes(value: number, locale = tag()): string {
	if (!Number.isFinite(value) || value <= 0) return `0 B`;
	let unit = 0;
	let scaled = value;
	while (scaled >= 1024 && unit < BYTE_UNITS.length - 1) {
		scaled /= 1024;
		unit++;
	}
	// 1023.96 MiB would round to "1024 MiB": move up instead.
	if (Math.round(scaled * 10) / 10 >= 1024 && unit < BYTE_UNITS.length - 1) {
		scaled /= 1024;
		unit++;
	}
	return `${number(scaled, locale, scaled >= 100 || unit === 0 ? 0 : 1)} ${BYTE_UNITS[unit]}`;
}

/** "3 / 16 GiB" when both share a unit, otherwise "512 MiB / 16 GiB". */
export function bytesOf(used: number, total: number, locale = tag()): string {
	const a = bytes(used, locale);
	const b = bytes(total, locale);
	const [aValue, aUnit] = a.split(' ');
	const bUnit = b.split(' ')[1];
	return aUnit === bUnit && used > 0 ? `${aValue} / ${b}` : `${a} / ${b}`;
}

/** Whole percent, clamped to 0–999 so a broken report cannot blow up a layout. */
export function percent(part: number, whole: number): number {
	if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return 0;
	return Math.min(999, Math.max(0, Math.round((part / whole) * 100)));
}

export function formatPercent(part: number, whole: number, locale = tag()): string {
	return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(
		percent(part, whole) / 100
	);
}

/** Memory in the workload form is entered in MiB. */
export const mibToBytes = (mib: number): number => Math.round(mib * MIB);
export const bytesToMib = (value: number): number => Math.round(value / MIB);
