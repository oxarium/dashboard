import { getContext, setContext } from 'svelte';

/**
 * Whether content sits on a card's surface. A card says so to everything inside it; a table or a
 * list that finds itself outside one frames itself as a card, so nothing is ever read on the paper.
 */
const KEY = Symbol('surface');

export function setOnCard(): void {
	setContext(KEY, true);
}

export function onCard(): boolean {
	return getContext<boolean | undefined>(KEY) ?? false;
}
