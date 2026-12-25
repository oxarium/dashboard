// Restore targets. People pick a time in their own time zone (shown next to the field); the API
// gets UTC. A time must lie inside the restore window [earliest, latest] (database.md).

export type RestoreWindow = { earliest: string | null; latest: string | null };

export type TimeError = 'required' | 'invalid' | 'no_window' | 'before_window' | 'after_window';
export type TimeCheck = { ok: true; iso: string } | { ok: false; error: TimeError };

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** A `datetime-local` value ("2026-12-11T10:30" or with seconds), read in the local time zone. */
export function parseLocalInput(value: string): Date | null {
	const match = LOCAL_INPUT.exec(value.trim());
	if (!match) return null;
	const [, y, mo, d, h, mi, s] = match;
	const [year, month, day, hour, minute] = [y, mo, d, h, mi].map(Number);
	const second = s ? Number(s) : 0;
	const date = new Date(year, month - 1, day, hour, minute, second);
	// Reject rollovers such as 2026-02-31.
	if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
		return null;
	}
	return date;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The local-time `datetime-local` value for an instant, to the second. */
export function toLocalInput(date: Date): string {
	return (
		`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
		`T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
	);
}

/** Input bounds, to whole seconds inside the window (the field cannot express milliseconds). */
export function inputBounds(window: RestoreWindow): { min: string; max: string } | null {
	if (!window.earliest || !window.latest) return null;
	const min = new Date(Math.ceil(Date.parse(window.earliest) / 1000) * 1000);
	const max = new Date(Math.floor(Date.parse(window.latest) / 1000) * 1000);
	if (min > max) return null;
	return { min: toLocalInput(min), max: toLocalInput(max) };
}

export function checkRestoreTime(value: string, window: RestoreWindow): TimeCheck {
	if (!value.trim()) return { ok: false, error: 'required' };
	const date = parseLocalInput(value);
	if (!date) return { ok: false, error: 'invalid' };
	if (!window.earliest || !window.latest) return { ok: false, error: 'no_window' };
	const at = date.getTime();
	if (at < Date.parse(window.earliest)) return { ok: false, error: 'before_window' };
	if (at > Date.parse(window.latest)) return { ok: false, error: 'after_window' };
	return { ok: true, iso: date.toISOString() };
}

/** "UTC+07:00" for an instant in the local time zone. */
export function utcOffset(date: Date): string {
	const minutes = -date.getTimezoneOffset();
	const sign = minutes >= 0 ? '+' : '−';
	const abs = Math.abs(minutes);
	return `UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** "Asia/Jakarta (UTC+07:00)": the zone people pick times in. */
export function timeZoneLabel(date = new Date()): string {
	let zone = '';
	try {
		zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	} catch {
		// Some environments have no zone name; the offset is enough.
	}
	const offset = utcOffset(date);
	return zone && zone !== 'UTC' ? `${zone} (${offset})` : offset;
}

/** Position of an instant on the window's timeline, 0–100. */
export function windowPosition(iso: string, window: RestoreWindow): number {
	if (!window.earliest || !window.latest) return 0;
	const start = Date.parse(window.earliest);
	const span = Date.parse(window.latest) - start;
	if (!(span > 0)) return 100;
	return Math.min(100, Math.max(0, ((Date.parse(iso) - start) / span) * 100));
}

/**
 * The size of a database's backups, once it is known. The control plane counts it once a day:
 * until the first count after the first backup it says 0 (or null), and "0 B of backups" would
 * be wrong, so nothing is shown.
 */
export function knownBackupSize(storageBytes: number | null | undefined): number | null {
	return typeof storageBytes === 'number' && storageBytes > 0 ? storageBytes : null;
}
