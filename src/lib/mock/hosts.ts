/**
 * The hosts a server hands out: the hosted edition's under oxarium.app, a self-hosted server's under
 * its own domain (example.com in the demo). Set from the edition before the demo's data is made,
 * since the seed writes them into its records.
 */
export const hosts = {
	/** Apps' generated addresses: `<service>-<ref>.<apps>`; the registry is `registry.<apps>`. */
	apps: 'oxarium.app',
	/** A project's API host: `<ref>.<api>`. */
	api: 'apps.oxarium.app',
	/** Workspaces' sign-in: `<workspace>.<auth>`. */
	auth: 'auth.oxarium.app',
	/** The console's own origin: webhooks, payment and receipt pages. */
	console: 'https://acme.oxarium.app'
};

export function setEdition(cloud: boolean): void {
	if (cloud) {
		hosts.apps = 'oxarium.app';
		hosts.api = 'apps.oxarium.app';
		hosts.auth = 'auth.oxarium.app';
		hosts.console = 'https://acme.oxarium.app';
	} else {
		hosts.apps = 'apps.example.com';
		hosts.api = 'apps.example.com';
		hosts.auth = 'auth.example.com';
		hosts.console = 'https://console.example.com';
	}
}
