import { m } from '#lib/paraglide/messages.js';
import { toast } from 'svelte-sonner';

/**
 * For code that loads when it is first wanted (a dialog, the palette, the toasts). Without a
 * connection that load fails, and a failed load thrown into the page replaces the whole page
 * with the error page. A patient loader waits instead: it asks again when the connection is
 * back, and what wanted the code appears then. `say`: someone pressed something for it, so tell
 * them why nothing opened.
 */
export function patient<T>(load: () => Promise<T>, say = false): () => Promise<T> {
	return () =>
		load().catch(
			() =>
				new Promise<T>((resolve) => {
					if (say) toast.message(m.error_network());
					const again = () =>
						void load().then(
							(loaded) => {
								window.removeEventListener('online', again);
								resolve(loaded);
							},
							() => {}
						);
					window.addEventListener('online', again);
				})
		);
}
