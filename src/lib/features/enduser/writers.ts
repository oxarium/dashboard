import { m } from '#lib/paraglide/messages.js';
import type { Attribute } from './api';
import { WRITABLE } from './labels';

/** At most this many projects write one shared attribute (the API's limit). */
export const WRITERS_MAX = 500;

/**
 * Whether this control plane keeps writers: it sends `writers` on every definition (`null` for a
 * project's own). An older one sends no such field; with no definition yet there is nothing to
 * tell, and the newer answer is assumed (the list is only sent when something is chosen).
 */
export function keepsWriters(attributes: readonly Attribute[] | undefined): boolean {
	if (!attributes || attributes.length === 0) return true;
	return attributes.some((attribute) => attribute.writers !== undefined);
}

/**
 * Who writes a shared attribute, for a table cell: at most two project names and "+3", or
 * "People in the console" when no project does. `null` for a project's own attribute, or when
 * the control plane sends no list.
 */
export function writersText(
	attribute: Pick<Attribute, 'scope' | 'writers'>,
	names: ReadonlyMap<string, string>
): { shown: string; all: string } | null {
	if (attribute.scope !== 'workspace' || !Array.isArray(attribute.writers)) return null;
	if (attribute.writers.length === 0) {
		const none = m.enduser_attr_written_console();
		return { shown: none, all: none };
	}
	const labels = attribute.writers.map((id) => names.get(id) ?? id.slice(0, 8));
	const first = labels.slice(0, 2).join(', ');
	const rest = labels.length - 2;
	return {
		shown: rest > 0 ? `${first} ${m.enduser_attr_writers_more({ count: rest })}` : first,
		all: labels.join(', ')
	};
}

/**
 * The list's "Changed by": who writes the attribute, in one cell. A project's own attribute (or
 * any on an older control plane) says whose backend; a shared one names its projects in place of
 * "Your backend" ("Storefront, Checkout +2", with "and the user" when users write it too), or
 * "People in the console" when no project does.
 */
export function changedByText(
	attribute: Pick<Attribute, 'scope' | 'writers' | 'writable_by'>,
	names: ReadonlyMap<string, string>
): { shown: string; all: string } {
	const writers = writersText(attribute, names);
	if (!writers) {
		const own = WRITABLE[attribute.writable_by]();
		return { shown: own, all: own };
	}
	if (attribute.writers?.length === 0 || attribute.writable_by !== 'user') return writers;
	return {
		shown: m.enduser_attr_writers_and_user({ projects: writers.shown }),
		all: m.enduser_attr_writers_and_user({ projects: writers.all })
	};
}
