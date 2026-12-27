/**
 * The address of a repository as the server reads it (contract compute.md, "Any other Git"):
 * looked at here first, so that nobody has a project made for an address that is none.
 */
export type AddressProblem =
	| 'required'
	| 'too_long'
	| 'invalid_format'
	| 'credentials_in_url'
	| 'private_address'
	| 'ssh_address_required';

export type Address = {
	ssh: boolean;
	host: string;
	/** '' = the usual one. */
	port: string;
	/** `acme/shop`. */
	name: string;
};

const LENGTH_MAX = 500;
const LABEL = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const PART = /^(?:[A-Za-z0-9\-._~+]|%[2-9A-Fa-f][0-9A-Fa-f])+$/;
const PRIVATE =
	/^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.|^\[(?:::1?|f[cd]|fe[89ab])/;

/** Also `git@host:path`, as `git clone` takes it, and an address without its `https://`. */
export function readAddress(raw: string): Address | AddressProblem {
	const typed = raw.trim();
	if (!typed) return 'required';
	if (typed.length > LENGTH_MAX) return 'too_long';
	if (/[\s\\\p{Cc}]/u.test(typed)) return 'invalid_format';
	const short = typed.includes('://') ? null : /^([^/:]*@[^/:]*):\/*(.*)$/.exec(typed);
	const long = short
		? `ssh://${short[1]}/${short[2]}`
		: typed.includes('://')
			? typed
			: `https://${typed}`;
	const ssh = /^ssh:\/\//i.test(long);
	if (!ssh && !/^https:\/\//i.test(long)) return 'invalid_format';
	let url: URL;
	try {
		// A browser reads the name of a server only for the web's own schemes.
		url = new URL(long.replace(/^ssh/i, 'https'));
	} catch {
		return 'invalid_format';
	}
	if (url.password || (url.username && !ssh)) return 'credentials_in_url';
	if (/[?#]/.test(long) || !/^[\w.-]*$/.test(url.username) || url.username.startsWith('-'))
		return 'invalid_format';
	const path = url.pathname.replace(/\/+$/, '');
	if (
		!path ||
		!path
			.slice(1)
			.split('/')
			.every((part) => PART.test(part))
	)
		return 'invalid_format';
	const host = url.hostname;
	const number = /^[\d.]+$/.test(host) || host.startsWith('[');
	if (PRIVATE.test(host) && number) return 'private_address';
	if (!number && !(host.includes('.') && host.split('.').every((label) => LABEL.test(label))))
		return 'invalid_format';
	const typedPort = /^ssh:\/\/[^/]*:(\d+)(?:\/|$)/i.exec(long)?.[1];
	const port = ssh ? (typedPort === '22' ? '' : (typedPort ?? '')) : url.port;
	if (Number(port || 1) === 0) return 'invalid_format';
	return { ssh, host, port, name: path.slice(1).replace(/(?<=[^/])\.git$/, '') };
}

/** What the server says when a key is to open an address whose SSH port only its owner knows. */
export const keyProblem = (address: Address): AddressProblem | null =>
	!address.ssh && address.port ? 'ssh_address_required' : null;

/** A name for the project: what the repository itself is called. */
export function projectName(address: Address): string {
	const last = address.name.split('/').at(-1) ?? '';
	try {
		return decodeURIComponent(last).slice(0, 64);
	} catch {
		return last.slice(0, 64);
	}
}

/** Where on a host its owner adds a key that may read, and has it tell of each push. */
const HOSTS: Record<string, { label: string; keys: string; hooks: string }> = {
	'github.com': { label: 'GitHub', keys: '/settings/keys/new', hooks: '/settings/hooks/new' },
	'gitlab.com': {
		label: 'GitLab',
		keys: '/-/settings/repository#js-deploy-keys-settings',
		hooks: '/-/hooks'
	},
	'bitbucket.org': { label: 'Bitbucket', keys: '/admin/access-keys/', hooks: '/admin/webhooks' },
	'codeberg.org': { label: 'Codeberg', keys: '/settings/keys', hooks: '/settings/hooks' }
};

export type HostPages = {
	label: string;
	repository: string;
	/** Known only for the large hosts: elsewhere the repository's own page has to do. */
	keys: string;
	hooks: string;
};

/** The repository's pages on the web. `url` is the link's own address, as the server keeps it. */
export function pagesOf(url: string): HostPages | null {
	const address = readAddress(url);
	if (typeof address === 'string') return null;
	const at = address.port && !address.ssh ? `${address.host}:${address.port}` : address.host;
	const repository = `https://${at}/${address.name}`;
	const host = HOSTS[address.host];
	return {
		label: host?.label ?? address.host,
		repository,
		keys: repository + (host?.keys ?? ''),
		hooks: repository + (host?.hooks ?? '')
	};
}
