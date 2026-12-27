import type { components } from '#lib/api/schema-draft.js';
import type { Deployment } from './api';

export type FoundApp = components['schemas']['DeploymentChoice']['apps'][number];

/** The one that most people mean: the site, and not what is written about it. */
export function likely(apps: readonly Pick<FoundApp, 'name'>[]): string | undefined {
	const called = (name: string) => apps.find((one) => one.name === name);
	const one = called('web') ?? called('app') ?? called('www');
	return (one ?? apps.find(({ name }) => name !== 'docs') ?? apps[0])?.name;
}

/** Several apps in one repository (contract compute.md): the ones that somebody wants to run. */
export class Choice {
	#failed: () => Deployment | undefined;
	/** What somebody changed, and at which deployment. */
	#changed = $state.raw<{ at: string; names: string[] } | null>(null);

	/** `failed` answers a deployment only while the next one may begin with the answer. */
	constructor(failed: () => Deployment | undefined) {
		this.#failed = failed;
	}

	get apps(): readonly FoundApp[] {
		return this.#failed()?.choice?.apps ?? [];
	}
	get open(): boolean {
		return this.apps.length > 0;
	}
	/** Their names, in the order in which they are shown. */
	get picked(): string[] {
		const first = likely(this.apps);
		if (this.#changed && this.#changed.at === this.#failed()?.id) return this.#changed.names;
		return first ? [first] : [];
	}
	pick(name: string, on: boolean): void {
		const at = this.#failed()?.id;
		if (!at) return;
		const { picked } = this;
		const names = this.apps
			.map((one) => one.name)
			.filter((one) => (one === name ? on : picked.includes(one)));
		this.#changed = { at, names };
	}
}
