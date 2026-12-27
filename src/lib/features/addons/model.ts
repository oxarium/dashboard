// What the add-ons' screens work out by themselves. Pure, so it is tested alone.
import type { AppSummary } from '#lib/features/apps/api.js';
import { IN_FLIGHT, type ServiceRuntime, type ServiceStatus } from '#lib/features/compute/api.js';
import { memoryUsed } from '#lib/features/compute/status.js';
import { m } from '#lib/paraglide/messages.js';
import type { Addon } from './api';

/** A name in the environment's network, short enough to stand in a host (contract addons.md). */
export const ADDON_NAME_MAX = 20;

/** What most projects ask for first; the others follow by name. */
const FIRST = ['redis', 'mysql'];
const place = ({ slug }: AppSummary): number =>
	FIRST.includes(slug) ? FIRST.indexOf(slug) : FIRST.length;

/** What can be added to a project: the apps that give it variables. */
export const addable = (apps: readonly AppSummary[]): AppSummary[] =>
	apps
		.filter((app) => app.gives.length > 0)
		.sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name));

/** From the state that asks for somebody to the one that asks for nobody. */
const WORST: readonly ServiceStatus[] = [
	'failed',
	'degraded',
	'starting',
	'not_deployed',
	'stopped',
	'paused',
	'running',
	'sleeping',
	'scheduled'
];

/** How an add-on is: as its service, with several as the worst of them. null: not known yet. */
export function stateOf(
	{ deployment_id, latest_deployment }: Pick<Addon, 'deployment_id' | 'latest_deployment'>,
	services: readonly Pick<ServiceRuntime, 'status'>[] | undefined
): ServiceStatus | null {
	if (deployment_id === null)
		return latest_deployment && !IN_FLIGHT.has(latest_deployment.status) ? 'failed' : 'starting';
	if (!services) return null;
	return WORST.find((status) => services.some((one) => one.status === status)) ?? 'starting';
}

export const servicesOf = (
	services: readonly ServiceRuntime[] | undefined,
	addon: Pick<Addon, 'id'>
): ServiceRuntime[] | undefined => services?.filter((one) => one.addon?.id === addon.id);

/** What all of it uses of the memory now; null while nothing reports. */
export function memoryOf(services: readonly ServiceRuntime[] | undefined): number | null {
	const used = (services ?? []).map(memoryUsed).filter((one) => one !== null);
	return used.length === 0 ? null : used.reduce((sum, one) => sum + one, 0);
}

/** The one that a page is about: by its name, and one that was removed only if no other has it. */
export const named = (addons: readonly Addon[] | undefined, name: string): Addon | undefined => {
	const all = (addons ?? []).filter((one) => one.name === name);
	return all.find((one) => one.removed_at === null) ?? all[0];
};

/** Its name in the catalogue, where its name in the project does not say it already. */
export const otherTitle = ({ name, title }: Pick<Addon, 'name' | 'title'>): string | null =>
	title.toLowerCase() === name ? null : title;

/** A variable needs a name: what a form says of those that somebody emptied. */
export const emptyKeys = (keys: Readonly<Record<string, string>>): Record<string, string> =>
	Object.fromEntries(
		Object.entries(keys)
			.filter(([, key]) => key.trim() === '')
			.map(([own]) => [`variables.${own}`, m.field_required()])
	);

/** A password stands in the value: only the call that reveals it returns it. */
export const isHidden = (text: string): boolean => text.includes('••••••••');
