export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'theme';

function read(): ThemePreference {
	try {
		const value = localStorage.getItem(STORAGE_KEY);
		return value === 'light' || value === 'dark' ? value : 'system';
	} catch {
		return 'system';
	}
}

class Theme {
	preference = $state<ThemePreference>('system');
	#systemDark = $state(false);

	readonly resolved = $derived<'light' | 'dark'>(
		this.preference === 'system' ? (this.#systemDark ? 'dark' : 'light') : this.preference
	);

	/** Call once from the root layout. Keeps the class on <html> in sync with the preference. */
	init(): () => void {
		this.preference = read();
		const media = window.matchMedia('(prefers-color-scheme: dark)');
		this.#systemDark = media.matches;
		const onChange = (event: MediaQueryListEvent) => (this.#systemDark = event.matches);
		media.addEventListener('change', onChange);
		return () => media.removeEventListener('change', onChange);
	}

	apply(): void {
		document.documentElement.classList.toggle('dark', this.resolved === 'dark');
	}

	set(preference: ThemePreference): void {
		this.preference = preference;
		try {
			if (preference === 'system') localStorage.removeItem(STORAGE_KEY);
			else localStorage.setItem(STORAGE_KEY, preference);
		} catch {
			// Private mode: the choice lasts for this tab only.
		}
	}
}

export const theme = new Theme();
