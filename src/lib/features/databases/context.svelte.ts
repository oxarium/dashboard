// What every database tab needs, provided once by the database layout (environment or workspace).
import type { Database, Role } from '#lib/api/types.js';
import type { ResolvedPathname } from '$app/types';
import { getContext, setContext } from 'svelte';
import { gate, type DbAction, type Gate } from './permissions';

export type DatabaseScope = {
	readonly db: Database;
	readonly role: Role | undefined;
	/** Production environment or the Workspace DB: stricter rules, confirmations name it. */
	readonly production: boolean;
	/** "production", "preview", or the workspace name for the Workspace DB. */
	readonly label: string;
	/** Name passed to `oxa db tunnel --env`; absent for the Workspace DB. */
	readonly envName: string | undefined;
	/** Variables page of this environment (managed variables live there). */
	readonly variablesHref: ResolvedPathname | undefined;
	/** Base path of the database pages; tabs append `/tables`, `/sql`, … */
	readonly base: ResolvedPathname;
	/** What else goes back when this database does: said before a restore. */
	readonly restoreNote?: string;
};

export class DatabaseContext {
	#get: () => DatabaseScope;

	constructor(get: () => DatabaseScope) {
		this.#get = get;
	}

	get db() {
		return this.#get().db;
	}
	get production() {
		return this.#get().production;
	}
	get label() {
		return this.#get().label;
	}
	get envName() {
		return this.#get().envName;
	}
	get variablesHref() {
		return this.#get().variablesHref;
	}
	get base() {
		return this.#get().base;
	}
	get role() {
		return this.#get().role;
	}
	get restoreNote() {
		return this.#get().restoreNote;
	}

	gate(action: DbAction): Gate {
		const scope = this.#get();
		return gate(scope.role, action, scope.db, scope.production);
	}

	tab(path: '' | 'tables' | 'sql' | 'backups' | 'settings'): ResolvedPathname {
		return (path ? `${this.base}/${path}` : this.base) as ResolvedPathname;
	}
}

const KEY = Symbol('database');

export function provideDatabase(context: DatabaseContext): DatabaseContext {
	return setContext(KEY, context);
}

export function useDatabase(): DatabaseContext {
	const context = getContext<DatabaseContext | undefined>(KEY);
	if (!context) throw new Error('useDatabase() outside a database layout');
	return context;
}
