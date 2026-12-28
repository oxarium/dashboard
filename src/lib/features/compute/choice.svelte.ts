import type { components } from '#lib/api/schema-draft.js';
import type { Deployment } from './api';

export type FoundApp = components['schemas']['FoundApp'];
export type FoundCompose = NonNullable<components['schemas']['DeploymentChoice']['compose']>;

/** The one that most people mean: the site, and not what is written about it. */
export function likely(apps: readonly Pick<FoundApp, 'name'>[]): string | undefined {
	const called = (name: string) => apps.find((one) => one.name === name);
	const one = called('web') ?? called('app') ?? called('www');
	return (one ?? apps.find(({ name }) => name !== 'docs') ?? apps[0])?.name;
}

/** It failed at something that its compose file can be asked about: a value, or what runs first. */
export const asksAgain = (failure: string | null | undefined): boolean =>
	failure === 'config_invalid' || failure === 'release_command_failed';

/**
 * What of a repository runs (contract compute.md): some of its apps, or everything that a compose
 * file in it lists.
 */
export class Choice {
	#failed: () => Deployment | undefined;
	/** What somebody changed, and at which deployment. */
	#changed = $state.raw<{ at: string; names?: string[]; whole?: boolean } | null>(null);

	/** `failed` answers a deployment only while the next one may begin with the answer. */
	constructor(failed: () => Deployment | undefined) {
		this.#failed = failed;
	}

	get #own() {
		return this.#changed?.at === this.#failed()?.id ? this.#changed : null;
	}
	#change(what: { names?: string[]; whole?: boolean }): void {
		const at = this.#failed()?.id;
		if (at) this.#changed = { ...this.#own, ...what, at };
	}

	get apps(): readonly FoundApp[] {
		return this.#failed()?.choice?.apps ?? [];
	}
	/** The compose file that can run in place of them. */
	get compose(): FoundCompose | null {
		return this.#failed()?.choice?.compose ?? null;
	}
	get open(): boolean {
		return this.apps.length > 0 || this.compose !== null;
	}
	/** Everything in that file runs. */
	get whole(): boolean {
		return this.compose !== null && (this.apps.length === 0 || (this.#own?.whole ?? true));
	}
	set whole(on: boolean) {
		this.#change({ whole: on });
	}
	/** The names of the apps, in the order in which they are shown. */
	get picked(): string[] {
		const first = likely(this.apps);
		return this.#own?.names ?? (first ? [first] : []);
	}
	pick(name: string, on: boolean): void {
		const { picked } = this;
		const names = this.apps
			.map((one) => one.name)
			.filter((one) => (one === name ? on : picked.includes(one)));
		this.#change({ names });
	}
	get made(): boolean {
		return this.whole || this.picked.length > 0;
	}

	/**
	 * The compose file that the next deployment is about, and the one that has found it: it was
	 * picked just now, or the project runs it and something in it has to be answered or changed.
	 */
	get file(): { deployment: string; path: string } | null {
		const one = this.#failed();
		const asks = asksAgain(one?.status_message) ? one?.source.compose_file : null;
		const path = this.whole ? this.compose?.file : asks;
		return one && path ? { deployment: one.id, path } : null;
	}
}
