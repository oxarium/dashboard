// What the server says of a compose file while somebody answers its questions: their own one in the
// editor (ComposePage.svelte), or the one that a build has found in the project's repository
// (RepositoryFile.svelte).
import { ApiError, hasCode, type ComposeFinding } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';
import { createQuery, type CreateQueryResult } from '@tanstack/svelte-query';
import { untrack } from 'svelte';
import {
	checkQuery,
	type AppCheck,
	type AppPort,
	type AppQuestion,
	type AppRelease,
	type AppSettings,
	type CheckSource
} from './api';
import { answers, inTheWay, unanswered } from './model';

/** Asked for after the last key. */
const PAUSE = 500;

/** A page as one word: "web:3000". */
export const pageName = (one: AppPort): string => `${one.service}:${one.port}`;

export class ComposeCheck {
	/** `${NAME}` → what was typed. */
	values = $state<Record<string, string>>({});
	/** Compose service → whether Oxarium's Postgres stands in for it. */
	managed = $state<Record<string, boolean>>({});
	/**
	 * What the web page could be: asked while the file leaves it open, and shown until the file is one
	 * that does not. Of one service with several ports it is the first, unless changed.
	 */
	offered = $state.raw<readonly AppPort[]>([]);
	/** Nothing in the file says which of them it is. */
	unclear = $state(false);
	/** What runs once before a new version of a service starts, as it was found. */
	commands = $state.raw<readonly AppRelease[]>([]);
	/** Compose service → what somebody has put in place of that. Nothing: nothing runs. */
	changed = $state<Record<string, string>>({});
	/** The pages as somebody has put them: the first is the app's address. */
	#pages = $state.raw<readonly AppPort[]>([]);
	#asked = $state.raw<CheckSource | null>(null);
	#settled = $state(true);
	#file: () => CheckSource | null;
	#query: CreateQueryResult<AppCheck>;

	/**
	 * `file`: its text, or the deployment whose build has found it; null while there is nothing to
	 * look at. `projectId`: the project that it changes.
	 */
	constructor(
		workspaceId: () => string,
		file: () => CheckSource | null,
		projectId?: () => string | undefined
	) {
		this.#file = file;
		$effect(() => {
			const next = this.#source;
			this.#settled = false;
			const timer = setTimeout(
				() => {
					this.#asked = next;
					this.#settled = true;
				},
				untrack(() => this.#asked) === null ? 0 : PAUSE
			);
			return () => clearTimeout(timer);
		});
		this.#query = createQuery(() => ({
			...checkQuery(workspaceId(), this.#asked ?? {}, projectId?.()),
			enabled: this.#asked !== null
		}));
		$effect(() => {
			const { answer } = this;
			if (!answer) return;
			// Afterwards the answer is about what was typed.
			if (Object.keys(this.changed).length === 0) this.commands = answer.release;
			const chosen = this.#pages[0];
			if (answer.web_choices.length > 0) {
				this.offered = answer.web_choices;
				this.unclear = !chosen && answer.web.length === 0;
			} else if (!chosen || !answer.web.some((one) => pageName(one) === pageName(chosen))) {
				this.offered = [];
				if (chosen) this.#pages = [];
			}
		});
	}

	#source = $derived.by<CheckSource | null>(() => {
		const file = this.#file();
		if (!file) return null;
		const { settings } = this;
		return {
			...file,
			...(settings ? { settings } : {}),
			values: { ...this.values },
			managed: { ...this.managed }
		};
	});

	/** The last answer, also while the next one is asked for. */
	get answer(): AppCheck | undefined {
		return this.#asked === null ? undefined : this.#query.data;
	}
	/** Why there is none. */
	get error(): Error | null {
		return this.#query.error;
	}
	/** Docker Compose would not read this file either. */
	get unreadable(): readonly ComposeFinding[] {
		const { error } = this;
		return error instanceof ApiError && hasCode(error, 'compose_invalid') ? error.findings : [];
	}
	/** Something has changed since the last answer. */
	get pending(): boolean {
		return this.#query.isFetching || !this.#settled;
	}
	refetch = () => this.#query.refetch();

	/** What stands in the way of it. */
	get errors(): readonly ComposeFinding[] {
		return this.error ? this.unreadable : inTheWay(this.answer?.errors ?? []);
	}
	/** What is done differently. The memory that it needs is said beside what it creates. */
	get notes(): readonly ComposeFinding[] {
		const notes = this.error ? [] : (this.answer?.notes ?? []);
		return notes.filter((one) => one.code !== 'too_much_memory');
	}

	/** The page behind the app's address. */
	get page(): string {
		const first = this.#pages[0] ?? this.answer?.web[0];
		return first ? pageName(first) : '';
	}
	set page(name: string) {
		const chosen = this.offered.find((one) => pageName(one) === name);
		if (!chosen) return;
		// Another service with a page keeps its own address.
		const others = (this.answer?.web ?? []).filter((one) => one.service !== chosen.service);
		this.#pages = [chosen, ...others];
	}
	/** What runs before the services start, once somebody has changed something about it. */
	get #release(): Record<string, string> | undefined {
		const now = this.commands.map(
			({ service, command }) => [service, (this.changed[service] ?? command).trim()] as const
		);
		if (now.every(([, command], i) => command === this.commands[i].command)) return undefined;
		return Object.fromEntries(now.filter(([, command]) => command !== ''));
	}
	/** The content of `oxarium.json`: that of the file, with what somebody has chosen here. */
	get settings(): AppSettings | undefined {
		const settings = this.#file()?.settings;
		const release = this.#release;
		if (this.#pages.length === 0 && !release) return settings;
		return {
			...settings,
			...(this.#pages.length > 0 ? { web: this.#pages } : {}),
			...(release ? { release } : {})
		};
	}

	/** Whether it asks for anything at all. */
	get asks(): boolean {
		const { answer } = this;
		const asked = (answer?.questions.length ?? 0) + (answer?.variables.length ?? 0);
		return asked + this.offered.length + this.commands.length > 0;
	}
	/** What has to be answered first, by the names of a form's fields. */
	missing(questions: readonly AppQuestion[]): Record<string, string> {
		const missing = Object.fromEntries(
			unanswered(questions, this.values).map((one) => [`values.${one.name}`, m.field_required()])
		);
		if (this.offered.length > 0 && !this.page) missing.web = m.apps_web_required();
		return missing;
	}
	/** What was typed belongs to the project now. */
	forget(): void {
		this.values = {};
		this.managed = {};
		this.offered = [];
		this.#pages = [];
		this.changed = {};
	}
	/** The answers that are worth sending. */
	get given(): Record<string, string> {
		const { answer } = this;
		return answer ? answers([...answer.questions, ...answer.variables], this.values) : {};
	}
}
