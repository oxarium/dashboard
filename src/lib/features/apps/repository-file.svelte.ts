import { FormController } from '#lib/components/common/form.svelte.js';
import type { ChosenFile } from '#lib/features/compute/definitions-api.js';
import { ComposeCheck } from './compose-check.svelte.js';

/**
 * The compose file of a project's repository that the next deployment is about, as the build before
 * it has found it: what it asks, and what somebody answers (contract apps.md).
 */
export class RepositoryFile {
	readonly check: ComposeCheck;
	/** Where it is asked. */
	element = $state<HTMLFormElement | null>(null);
	readonly form = new FormController(() => this.element);
	#file: () => { deployment: string; path: string } | null;

	constructor(workspaceId: () => string, file: () => { deployment: string; path: string } | null) {
		this.#file = file;
		this.check = new ComposeCheck(workspaceId, () => {
			const found = file();
			return found && { deployment_id: found.deployment };
		});
	}

	/** Something is to be shown of it. A server that has not kept the file answers nothing. */
	get open(): boolean {
		return this.#file() !== null && (!this.check.error || this.check.unreadable.length > 0);
	}
	/** What it asks is not known yet. */
	get loading(): boolean {
		return this.open && !this.check.error && !this.check.answer;
	}
	/** Something in the file itself has to be changed before it can run here. */
	get blocked(): boolean {
		return this.open && this.check.errors.length > 0;
	}
	/** Somebody has typed something. */
	get answered(): boolean {
		return this.open && (Object.keys(this.check.given).length > 0 || Boolean(this.check.settings));
	}

	/** Begins with it and with what was answered, unless something is missing: then the form says so. */
	async send(begin: (chosen: ChosenFile | undefined) => Promise<void>): Promise<void> {
		const { check } = this;
		const path = this.#file()?.path;
		if (!path || !this.open) return begin(path ? { compose_file: path } : undefined);
		if (!this.form.setFields(check.missing(check.answer?.questions ?? []))) return;
		const { settings, given, managed } = check;
		const chosen = {
			compose_file: path,
			...(settings ? { settings } : {}),
			...(Object.keys(given).length > 0 ? { values: given } : {}),
			...(Object.keys(managed).length > 0 ? { managed: { ...managed } } : {})
		};
		if (await this.form.run(() => begin(chosen), { fieldPrefix: 'source.' })) check.forget();
	}
}
