import type {
	Account,
	CannotBuild,
	CannotSandbox,
	Environment,
	Feature,
	Project,
	Role,
	Workspace
} from '#lib/api/types.js';
import { hasRole } from '#lib/api/types.js';
import { getContext, setContext } from 'svelte';

/** Feature keys from `GET /v1/meta`. Navigation only shows what the server enables. */
export type { Feature };

export type ShellState = {
	readonly account: Account;
	readonly workspaces: Workspace[];
	readonly workspace: Workspace | undefined;
	readonly project: Project | undefined;
	/** The open project was deleted (by someone else, or in another tab) while it was open. */
	readonly projectGone: boolean;
	readonly environments: Environment[];
	readonly environment: Environment | undefined;
	readonly features: ReadonlySet<string>;
	/** The hosted edition: workspaces start on a plan, and nobody but operators sees servers. */
	readonly cloud?: boolean;
	/** The open project's own services keep something on disks. */
	readonly disks?: boolean;
	/** Why no repository is built here, where `git` is not among the features. */
	readonly cannotBuild?: CannotBuild | undefined;
	/** Why there are no sandboxes here, where `sandboxes` is not among the features. */
	readonly cannotSandbox?: CannotSandbox | undefined;
};

export class Shell {
	#get: () => ShellState;

	constructor(get: () => ShellState) {
		this.#get = get;
	}

	get account() {
		return this.#get().account;
	}
	get workspaces() {
		return this.#get().workspaces;
	}
	get workspace() {
		return this.#get().workspace;
	}
	get project() {
		return this.#get().project;
	}
	get projectGone() {
		return this.#get().projectGone;
	}
	get environments() {
		return this.#get().environments;
	}
	get environment() {
		return this.#get().environment;
	}
	get cloud(): boolean {
		return this.#get().cloud === true;
	}
	get disks(): boolean {
		return this.#get().disks === true;
	}
	get cannotBuild(): CannotBuild | undefined {
		return this.#get().cannotBuild;
	}
	get cannotSandbox(): CannotSandbox | undefined {
		return this.#get().cannotSandbox;
	}
	get role(): Role | undefined {
		return this.workspace?.role;
	}

	has(feature: Feature): boolean {
		return this.#get().features.has(feature);
	}

	can(min: Role): boolean {
		return hasRole(this.role, min);
	}

	/** Instance operator on a server that has the fleet: may see the Servers area. */
	get operator(): boolean {
		return this.account.operator && this.has('fleet');
	}

	/** Must turn on two-step verification before changing anything (reads still work). */
	get mfaPending(): boolean {
		return this.account.mfa_required && !this.account.mfa_enabled;
	}
}

const KEY = Symbol('shell');

export function provideShell(shell: Shell): Shell {
	return setContext(KEY, shell);
}

export function useShell(): Shell {
	const shell = getContext<Shell | undefined>(KEY);
	if (!shell) throw new Error('useShell() outside the app shell');
	return shell;
}
