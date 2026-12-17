import { m } from '#lib/paraglide/messages.js';

/** How long something took, in its largest sensible unit: "48 s", "3 min", "2 h". */
export function span(ms: number): string {
	const seconds = Math.max(0, Math.round(ms / 1000));
	if (seconds < 90) return m.duration_seconds({ count: seconds });
	const minutes = Math.round(seconds / 60);
	if (minutes < 90) return m.duration_minutes({ count: minutes });
	return m.duration_hours({ count: Math.round(minutes / 60) });
}
