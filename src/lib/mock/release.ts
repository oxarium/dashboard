// The newest release and its upgrade (self-host.md "A new version"): operators of a self-hosted
// server only.
//
// `sessionStorage['oxarium-mock-release']` picks what is out, for tests and the review pictures:
// `newer` (0.1.2 is out, and an upgrade to it works), `broken` (it is out, and does not become
// healthy), `manual` (it is out, and this server cannot install it by itself) or `done` (0.1.2
// runs). Without it the newest one runs: nothing to do.
import type { InstanceRelease } from '#lib/features/instance/release.js';
import { isCloud } from './cloud';
import { audit, fail, json, requireOperator, validate, type Ctx, type Handler } from './context';

/** An upgrade that somebody asked for. */
export type MockUpgrade = { version: string; started_at: string };

const FLAG = 'oxarium-mock-release';
const SCENARIOS = ['newer', 'broken', 'manual', 'done'] as const;
const OLD = '0.1.1';
const NEW = '0.1.2';
/** A server takes a minute or two. */
const TAKES = 5_000;

const scenarioNow = () => {
	const flag = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(FLAG);
	return SCENARIOS.find((scenario) => scenario === flag);
};

function view(ctx: Ctx): InstanceRelease {
	const upgrade = ctx.db.upgrade;
	const over = upgrade !== undefined && Date.now() - Date.parse(upgrade.started_at) >= TAKES;
	if (over && scenarioNow() === 'newer') {
		// The new release runs, also after the page has loaded itself again.
		sessionStorage.setItem(FLAG, 'done');
		ctx.db.upgrade = undefined;
	}
	const scenario = scenarioNow();
	const out = scenario !== undefined && scenario !== 'done';
	return {
		version: scenario === 'done' ? NEW : OLD,
		newest: out
			? {
					version: NEW,
					notes_url: `https://github.com/oxarium/oxarium/releases/tag/v${NEW}`
				}
			: null,
		checked_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
		can_upgrade: scenario !== 'manual',
		upgrade: ctx.db.upgrade
			? {
					...ctx.db.upgrade,
					state: over ? 'failed' : 'running',
					error: over ? `upgrade to ${NEW} failed; ${OLD} runs again` : null
				}
			: null
	};
}

/** A self-hosted server's operators only; the hosted edition has none of this (404). */
function operatorHere(ctx: Ctx) {
	requireOperator(ctx);
	if (isCloud(ctx.db) || ctx.db.hosted) fail(404, 'not_found');
}

export const releaseRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/instance/release',
		(ctx) => {
			operatorHere(ctx);
			return json(200, view(ctx));
		}
	],
	[
		'POST',
		'/v1/instance/release/upgrade',
		(ctx) => {
			operatorHere(ctx);
			const now = view(ctx);
			if (!now.can_upgrade) fail(501, 'not_supported');
			if (now.upgrade?.state === 'running') fail(409, 'conflict');
			const version = typeof ctx.body.version === 'string' ? ctx.body.version : '';
			validate([['version', version === now.newest?.version, 'not_newest']]);
			ctx.db.upgrade = { version, started_at: new Date().toISOString() };
			audit(ctx, null, 'platform.upgrade_requested', null, { metadata: { version } });
			return json(202, view(ctx));
		}
	]
];
