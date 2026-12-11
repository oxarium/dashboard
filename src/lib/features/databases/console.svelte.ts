// What the SQL console remembers: the text in the editor and recent statements, per database.
// Memory only, never sessionStorage/localStorage: statements can contain personal data or
// secrets. Dropped on sign-out, on 401 and when the tab closes.
import { onClientReset } from '#lib/features/auth/session.js';

export type HistoryEntry = {
	id: number;
	sql: string;
	at: number;
	write: boolean;
	ok: boolean;
	rows: number | null;
	durationMs: number | null;
};

export const HISTORY_MAX = 30;

let nextId = 1;
const drafts = $state<Record<string, string>>({});
const history = $state<Record<string, HistoryEntry[]>>({});

export const consoleMemory = {
	draft(databaseId: string): string | undefined {
		return drafts[databaseId];
	},
	setDraft(databaseId: string, sql: string): void {
		drafts[databaseId] = sql;
	},
	history(databaseId: string): HistoryEntry[] {
		return history[databaseId] ?? [];
	},
	record(databaseId: string, entry: Omit<HistoryEntry, 'id' | 'at'>): void {
		const list = history[databaseId] ?? [];
		// The same statement again moves to the top instead of repeating.
		const rest = list.filter((item) => item.sql !== entry.sql || item.write !== entry.write);
		history[databaseId] = [{ ...entry, id: nextId++, at: Date.now() }, ...rest].slice(
			0,
			HISTORY_MAX
		);
	},
	clearHistory(databaseId: string): void {
		delete history[databaseId];
	},
	forget(): void {
		for (const key of Object.keys(drafts)) delete drafts[key];
		for (const key of Object.keys(history)) delete history[key];
	}
};

onClientReset(() => consoleMemory.forget());
