/** A shared clock for relative times; ticks every 30 s while something is subscribed. */
import { createSubscriber } from 'svelte/reactivity';

class Now {
	#subscribe = createSubscriber((update) => {
		const id = setInterval(update, 30_000);
		return () => clearInterval(id);
	});

	get current(): number {
		this.#subscribe();
		return Date.now();
	}
}

export const now = new Now();
