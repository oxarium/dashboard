import type { LinkRepository, RepositoryLink } from '#lib/features/compute/deploys-api.js';
import { m } from '#lib/paraglide/messages.js';
import { keyProblem, projectName, readAddress } from './address';
import { ADDRESS_PROBLEM } from './words';
import type { GitAuth } from './api';

/** What is typed into the fields of a repository's address, and the request it makes. */
export class TypedAddress {
	url = $state('');
	auth = $state<GitAuth>('none');
	username = $state('');
	/** Never read back: empty where one is stored means "as it is". */
	token = $state('');
	#before = $state<{ url: string; auth: GitAuth } | null>(null);

	constructor(link: RepositoryLink | null = null) {
		if (!link?.git) return;
		this.url = link.git.url;
		this.auth = link.git.auth;
		this.username = link.git.username ?? '';
		this.#before = { url: link.git.url, auth: link.git.auth };
	}

	/** The server has a token for this address already. */
	get stored(): boolean {
		return this.#before?.auth === 'token' && this.#before.url === this.url.trim();
	}

	/** What the repository is called: '' while the address is none. */
	get name(): string {
		const address = readAddress(this.url);
		return typeof address === 'string' ? '' : projectName(address);
	}

	get opens(): GitAuth {
		const address = readAddress(this.url);
		return typeof address !== 'string' && address.ssh ? 'key' : this.auth;
	}

	/** Field by field what is missing; none when it can be sent. */
	problems(): Record<string, string> {
		const address = readAddress(this.url);
		const problem =
			typeof address === 'string' ? address : this.opens === 'key' ? keyProblem(address) : null;
		return {
			...(problem ? { url: ADDRESS_PROBLEM[problem]() } : {}),
			...(this.opens === 'token' && !this.token && !this.stored
				? { token: m.field_required() }
				: {})
		};
	}

	get request(): LinkRepository {
		const auth = this.opens;
		return {
			provider: 'git',
			url: this.url.trim(),
			auth,
			...(auth === 'token'
				? {
						...(this.username.trim() ? { username: this.username.trim() } : {}),
						...(this.token ? { token: this.token } : {})
					}
				: {})
		};
	}
}
