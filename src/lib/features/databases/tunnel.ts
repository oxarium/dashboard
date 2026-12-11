// `oxa db tunnel` listens on 127.0.0.1 (default port 54329) and relays to the database router.

export const TUNNEL_PORT = 54329;

/** The URL a client uses through the tunnel (database `main`, TLS ends at the CLI). */
export function tunnelUrl(username: string, password: string, port = TUNNEL_PORT): string {
	const user = encodeURIComponent(username);
	const secret = encodeURIComponent(password);
	return `postgres://${user}:${secret}@127.0.0.1:${port}/main?sslmode=disable`;
}

/** Shell-safe: environment names are `[a-z0-9-]`, anything else is quoted. */
export function tunnelCommand(envName: string, port = TUNNEL_PORT): string {
	const env = /^[a-z0-9-]+$/.test(envName) ? envName : `'${envName.replace(/'/g, `'\\''`)}'`;
	return `oxa db tunnel --env ${env} --port ${port}`;
}
