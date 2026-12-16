/**
 * The print at the bottom of a page: one scene per area of the console (scripts/art/README.md).
 */
export type Scene = 'temple' | 'terraces' | 'lake' | 'harbour' | 'volcano';

const WS = '^/w/[^/]+';
const PROJECT = `${WS}/p/[^/]+`;
const AREAS: [RegExp, Scene][] = [
	[new RegExp(`^(${PROJECT}|/servers)/analytics(/|$)`), 'lake'],
	[new RegExp(`(${WS}/(billing|plan|usage|ledgers)|${PROJECT}/billing)(/|$)`), 'harbour'],
	[/^\/admin\/(invoices|payments|plans|subscriptions)(\/|$)/, 'harbour'],
	[/^\/(servers|admin)(\/|$)/, 'volcano'],
	[new RegExp(`${PROJECT}(/|$)`), 'terraces']
];

export function sceneFor(path: string): Scene {
	return AREAS.find(([area]) => area.test(path))?.[1] ?? 'temple';
}
