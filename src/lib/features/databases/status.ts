// Database status in words. Tone is never the only signal: every badge has its text and an icon
// shape (see StatusBadge). `sleeping` is a calm state, not a problem: the next connection wakes it.
import type {
	Database,
	DatabaseStatus,
	DatabaseStatusMessage,
	DatabaseTier
} from '#lib/api/types.js';
import type { StatusView } from '#lib/features/fleet/status.js';
import { m } from '#lib/paraglide/messages.js';

const STATUS: Record<DatabaseStatus, () => StatusView> = {
	provisioning: () => ({ label: m.db_status_provisioning(), tone: 'progress' }),
	ready: () => ({ label: m.db_status_ready(), tone: 'success' }),
	sleeping: () => ({ label: m.db_status_sleeping(), tone: 'idle' }),
	restoring: () => ({ label: m.db_status_restoring(), tone: 'progress' }),
	moving: () => ({ label: m.db_status_moving(), tone: 'progress' }),
	failed: () => ({ label: m.db_status_failed(), tone: 'danger' }),
	deleting: () => ({ label: m.db_status_deleting(), tone: 'progress' })
};

/** The draft's state the released types do not know yet (#44): archived, said as paused. */
const DRAFT_STATUS: Record<string, () => StatusView> = {
	archived: () => ({ label: m.db_status_paused(), tone: 'idle' })
};
export const isArchived = (database: { status: string }) => database.status === 'archived';

export const databaseStatusView = (status: DatabaseStatus): StatusView =>
	(
		STATUS[status] ??
		DRAFT_STATUS[status] ??
		(() => ({ label: status, tone: 'neutral' as const }))
	)();

/** States that change on their own: the page polls only while the database is in one. */
const TRANSITIONAL: ReadonlySet<string> = new Set([
	'provisioning',
	'restoring',
	'moving',
	'deleting'
]);

export function isTransitional(status: DatabaseStatus | undefined | null): boolean {
	return status !== undefined && status !== null && TRANSITIONAL.has(status);
}

/** Restoring and moving lock every change until the database is ready again. */
export function isLocked(status: DatabaseStatus): boolean {
	return isTransitional(status);
}

/** The console, schema and logins need a running or wakeable database. */
export function isQueryable(status: DatabaseStatus): boolean {
	return status === 'ready' || status === 'sleeping';
}

/** Restore works from a healthy database, and is also the way back from a failed one. */
export function canRestoreFrom(status: DatabaseStatus): boolean {
	return status === 'ready' || status === 'sleeping' || status === 'failed';
}

const MESSAGE: Record<DatabaseStatusMessage, () => string> = {
	node_down: m.db_message_node_down,
	provision_failed: m.db_message_provision_failed,
	restore_failed: m.db_message_restore_failed,
	image_pull_failed: m.db_message_image_pull_failed,
	unschedulable: m.db_message_unschedulable,
	over_quota: m.db_message_over_quota,
	archive_failing: m.db_message_archive_failing
};

/** The hosted edition: a fault of our servers is said as ours, with no server in the words. */
const HOSTED_MESSAGE: Partial<Record<DatabaseStatusMessage, () => string>> = {
	node_down: m.db_message_node_down_hosted,
	image_pull_failed: m.db_message_image_pull_failed_hosted,
	unschedulable: m.db_message_unschedulable_hosted
};

/** Codes of the draft contract the released types do not have yet. */
const DRAFT_MESSAGE: Record<string, () => string> = {
	// A self-hosted server's own disk, not a quota (database.md "Self-hosted servers").
	disk_full: m.db_message_disk_full
};

export const STATUS_MESSAGES = Object.keys(MESSAGE) as DatabaseStatusMessage[];

/** One actionable sentence for `status_message`; a code newer than this dashboard stays honest. */
export function statusMessageText(code: string | null | undefined, hosted = false): string | null {
	if (!code) return null;
	const text =
		(hosted && HOSTED_MESSAGE[code as DatabaseStatusMessage]) ||
		MESSAGE[code as DatabaseStatusMessage] ||
		DRAFT_MESSAGE[code];
	return text ? text() : m.db_message_unknown();
}

/** Short progress line for the transitional states. */
export function progressText(status: DatabaseStatus, hosted = false): string | null {
	switch (status) {
		case 'provisioning':
			return m.db_progress_provisioning();
		case 'restoring':
			return m.db_progress_restoring();
		case 'moving':
			return hosted ? m.db_progress_moving_hosted() : m.db_progress_moving();
		case 'deleting':
			return m.db_progress_deleting();
		default:
			return null;
	}
}

export const tierLabel = (tier: DatabaseTier): string =>
	tier === 'paid' ? m.db_tier_paid() : m.db_tier_free();

/**
 * A server without storage for backups answers `mode: "off"` (backend 0.1.0-rc.3): no backups and
 * nothing to restore. The contract's types have only `daily` and `pitr` yet.
 */
export type BackupMode = Database['backup']['mode'] | 'off';
export const backupsOff = (backup: { mode: string }): boolean => backup.mode === 'off';

export const backupModeLabel = (mode: BackupMode): string =>
	mode === 'off'
		? m.db_backup_mode_off()
		: mode === 'pitr'
			? m.db_backup_mode_pitr()
			: m.db_backup_mode_daily();
