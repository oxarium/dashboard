import { keys } from '#lib/api/keys.js';
import { queryClient } from '#lib/api/query-client.js';
import { setVariable, variablesQuery } from '#lib/features/variables/api.js';
import type { Variable } from '#lib/api/types.js';
import { createQuery, type CreateQueryResult } from '@tanstack/svelte-query';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import type { Deployment } from './api';
import { lacking } from './needs';

/**
 * What a deployment that failed may have failed for, and what somebody answers to it: variables that
 * builds do not see, and those that the repository's example lists and nobody has set.
 */
export class Missing {
	/** Values by their names; without one it stays unset. */
	readonly typed = new SvelteMap<string, string>();
	/** Names that builds go on without. */
	readonly kept = new SvelteSet<string>();
	#failed: () => Deployment | undefined;
	#variables: CreateQueryResult<Variable[]>;

	/** `failed` answers a deployment only while its variables may be changed. */
	constructor(failed: () => Deployment | undefined) {
		this.#failed = () => {
			const one = failed();
			return one?.status === 'failed' ? one : undefined;
		};
		this.#variables = createQuery(() => ({
			...variablesQuery(this.#failed()?.environment_id ?? ''),
			enabled: Boolean(this.#failed()?.needs)
		}));
	}

	/** Variables of the environment that this build named and did not see. */
	get unseen(): string[] {
		const named = this.#failed()?.needs?.build ?? [];
		const hidden = (this.#variables.data ?? []).filter((one) => !one.managed && !one.build);
		return named.filter((key) => hidden.some((one) => one.key === key));
	}
	/** What nobody has set yet: known once the build is through. */
	get unset(): { key: string; example: string }[] {
		const needs = this.#failed()?.needs ?? null;
		return this.#variables.data ? lacking(needs, this.#variables.data).variables : [];
	}
	get answered(): boolean {
		return (
			this.unseen.some((key) => !this.kept.has(key)) ||
			this.unset.some(({ key }) => this.typed.get(key)?.trim())
		);
	}

	async save(): Promise<void> {
		const environmentId = this.#failed()?.environment_id;
		if (!environmentId) return;
		const shown = this.unseen.filter((key) => !this.kept.has(key));
		const set = this.unset.flatMap(({ key }) => {
			const value = this.typed.get(key)?.trim();
			return value ? [[key, value] as const] : [];
		});
		try {
			for (const key of shown) await setVariable(environmentId, key, { build: true });
			for (const [key, value] of set) await setVariable(environmentId, key, { value });
			this.typed.clear();
		} finally {
			await queryClient.invalidateQueries({ queryKey: keys.variables(environmentId) });
		}
	}
}
