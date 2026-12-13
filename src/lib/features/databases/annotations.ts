// Words and icons for what changed a database's behaviour (#34): the "What changed" list and the
// markers on its graphs say the same thing.
import type { AnnotationKind, DatabaseAnnotation, MaintenanceWindow } from '#lib/api/types.js';
import { formatNumber } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import ArchiveIcon from '@lucide/svelte/icons/archive';
import ArrowRightLeftIcon from '@lucide/svelte/icons/arrow-right-left';
import DatabaseBackupIcon from '@lucide/svelte/icons/database-backup';
import FileCodeIcon from '@lucide/svelte/icons/file-code';
import HistoryIcon from '@lucide/svelte/icons/history';
import MemoryStickIcon from '@lucide/svelte/icons/memory-stick';
import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
import SunriseIcon from '@lucide/svelte/icons/sunrise';
import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
import type { Component } from 'svelte';
import { windowLabel } from './maintenance';

export const ANNOTATION_KIND: Record<
	AnnotationKind,
	{ label: () => string; icon: Component; danger?: boolean }
> = {
	settings: { label: m.db_change_settings, icon: SlidersHorizontalIcon },
	restart: { label: m.db_change_restart, icon: RotateCwIcon },
	oom: { label: m.db_change_oom, icon: MemoryStickIcon, danger: true },
	wake: { label: m.db_change_wake, icon: SunriseIcon },
	move: { label: m.db_change_move, icon: ArrowRightLeftIcon },
	restore: { label: m.db_change_restore, icon: HistoryIcon },
	backup: { label: m.db_change_backup, icon: DatabaseBackupIcon },
	migration: { label: m.db_change_migration, icon: FileCodeIcon },
	failure: { label: m.db_change_failure, icon: TriangleAlertIcon, danger: true },
	archive: { label: m.db_change_archive, icon: ArchiveIcon }
};

type Change = { from?: unknown; to?: unknown };
const isChange = (value: unknown): value is Change =>
	typeof value === 'object' && value !== null && ('from' in value || 'to' in value);

/** "Statement timeout: 30 s → 60 s" for the settings people can read; others stay in the summary. */
export function settingChanges(annotation: DatabaseAnnotation): string[] {
	if (annotation.kind !== 'settings') return [];
	const lines: string[] = [];
	const detail: Record<string, unknown> = annotation.detail;
	for (const [name, value] of Object.entries(detail)) {
		if (!isChange(value)) continue;
		if (name === 'statement_timeout_ms') {
			const seconds = (ms: unknown) =>
				typeof ms === 'number' ? `${formatNumber(ms / 1000)} s` : '—';
			lines.push(
				m.db_changes_from_to({
					name: m.db_statement_timeout(),
					from: seconds(value.from),
					to: seconds(value.to)
				})
			);
		} else if (name === 'maintenance_window') {
			const window = (w: unknown) => windowLabel(w as MaintenanceWindow | null);
			lines.push(
				m.db_changes_from_to({
					name: m.db_window(),
					from: window(value.from),
					to: window(value.to)
				})
			);
		}
	}
	return lines;
}

/** One line for a graph marker: "Out of memory: Postgres was killed". */
export const annotationLine = (annotation: DatabaseAnnotation) =>
	`${ANNOTATION_KIND[annotation.kind].label()}: ${annotation.summary}`;
