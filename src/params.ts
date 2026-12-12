import { defineParams } from '@sveltejs/kit/params';

/** The sections of a database page after the overview: `…/database/<tab>`. */
export const DB_TABS = ['tables', 'sql', 'backups', 'settings'] as const;
export type DbTab = (typeof DB_TABS)[number];

export const params = defineParams({
	dbtab: (param): DbTab | undefined => DB_TABS.find((tab) => tab === param),
	/** A section of a pillar page (`…/compute/deployments`). The page decides which ones exist. */
	tab: (param): string | undefined => (/^[a-z][a-z-]{0,23}$/.test(param) ? param : undefined)
});
