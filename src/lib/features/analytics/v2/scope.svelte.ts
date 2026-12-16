import type { Compare, RangeKey, V2Filter } from './api';

/**
 * The period and filters of the analytics sections, kept while moving between them (one
 * environment at a time: a new environment starts afresh).
 */
class Scope {
	environmentId = $state<string | undefined>(undefined);
	range = $state<RangeKey>('7d');
	compare = $state<Compare>('previous_period');
	filters = $state<V2Filter[]>([]);
	/** The project's analytics time zone: buckets are its wall times. */
	timeZone = $state(Intl.DateTimeFormat().resolvedOptions().timeZone);

	/** Starts over for another environment. */
	follow(environmentId: string | undefined) {
		if (environmentId === this.environmentId) return;
		this.environmentId = environmentId;
		this.filters = [];
	}

	add(filter: V2Filter) {
		const same = (f: V2Filter) => f.field === filter.field && f.op === filter.op;
		this.filters = [...this.filters.filter((f) => !same(f)), filter];
	}

	remove(index: number) {
		this.filters = this.filters.filter((_, i) => i !== index);
	}
}

export const scope = new Scope();
