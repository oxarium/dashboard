/**
 * How the rail takes its room: always open, icons only, or icons that open under the pointer.
 * The user's choice (a UI preference, not sensitive), kept across visits.
 */
export const RAIL_MODES = ['expanded', 'collapsed', 'hover'] as const;
export type RailMode = (typeof RAIL_MODES)[number];

const STORAGE_KEY = 'oxarium-rail';

function read(): RailMode {
	try {
		const value = localStorage.getItem(STORAGE_KEY);
		return RAIL_MODES.find((mode) => mode === value) ?? 'hover';
	} catch {
		return 'hover';
	}
}

class RailPreference {
	mode = $state<RailMode>(read());

	set(mode: RailMode): void {
		this.mode = mode;
		try {
			localStorage.setItem(STORAGE_KEY, mode);
		} catch {
			// Private mode: the choice lasts for this tab only.
		}
	}
}

export const rail = new RailPreference();
