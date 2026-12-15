import type { PlatformPlanName } from './api.js';

/**
 * What a cloud plan comes with, from the one table in prd.md "Cloud plans".
 *
 * A stand-in: `GET /v1/plans` does not carry these yet (asked of the contract's owner). This is
 * the only place the dashboard holds them; when the plan row carries its limits, read them there
 * and delete this file. The size's own numbers are not here: they come from
 * `GET /v1/compute/sizes` by name.
 */
export type CloudLimits = {
	/** Days a database can be restored back to any moment. */
	pitrDays: number;
	/** Days of backups that can be downloaded. */
	backupDays: number;
	/** The compute size the plan includes for every service and database. */
	size: string;
	/** Whether a larger size can be chosen (as a paid add-on). */
	selectable: boolean;
};

export const CLOUD_LIMITS: Partial<Record<PlatformPlanName, CloudLimits>> = {
	free: { pitrDays: 1, backupDays: 7, size: 'nano', selectable: false },
	pro: { pitrDays: 7, backupDays: 14, size: 'micro', selectable: true }
};
