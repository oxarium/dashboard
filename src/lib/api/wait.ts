import { m } from '#lib/paraglide/messages.js';

/** "45 s", "3 min", "2 h": a wait, rounded up so that trying again then works. */
export function waitText(seconds: number): string {
	if (seconds < 60) return m.duration_seconds({ count: Math.max(1, Math.ceil(seconds)) });
	if (seconds < 3600) return m.duration_minutes({ count: Math.ceil(seconds / 60) });
	return m.duration_hours({ count: Math.ceil(seconds / 3600) });
}
