/**
 * Whether the browser has a connection, as the browser itself reports it. A page that is open
 * keeps showing what it last loaded, so the shell says when that is all it can show.
 */
export const connection = $state({ online: true });

if (typeof window !== 'undefined') {
	const read = () => (connection.online = navigator.onLine);
	read();
	window.addEventListener('online', read);
	window.addEventListener('offline', read);
}
