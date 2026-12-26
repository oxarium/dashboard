import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { TOKEN_SCOPES } from '#lib/api/types.js';
import '#lib/api/error-copy.js';
import { errorMessage } from '#lib/api/errors.js';
import { withLocale } from '#lib/i18n/test-locale.js';
import { locales } from '#lib/paraglide/runtime.js';
import { APPROVAL_ACTION_LABEL, approvalActionLabel } from '#lib/features/approvals/actions.js';
import { actionLabel, LABELLED_ACTIONS } from '#lib/features/audit/actions.js';
import { instanceView } from '#lib/features/fleet/status.js';
import { SCOPE_LABEL } from '#lib/features/tokens/scopes.js';
// Adds the copy of the codes only a database answers with.
import './api';
import { KNOWN_SQLSTATES, sqlErrorText } from './sql-errors';
import { databaseStatusView, STATUS_MESSAGES, statusMessageText } from './status';

vi.mock('$app/env/public', () => ({ PUBLIC_API_URL: 'https://api.example.com' }));

// Everything the contract enumerates for iteration 3 must have words in every language.
const schema = readFileSync(new URL('../../api/schema.d.ts', import.meta.url), 'utf8');
// The audit log shows what the newest server writes.
const newest = readFileSync(new URL('../../api/schema-draft.d.ts', import.meta.url), 'utf8');
const enumOf = (pattern: RegExp, types = schema) =>
	[...(types.match(pattern)?.[1] ?? '').matchAll(/"([a-z_.:]+)"/g)].map((m) => m[1]);

const approvalActions = enumOf(/action: ("variable\.set"[^;]+);/, newest);
const databaseStatuses = enumOf(/DatabaseStatus: ([^;]+);/);
const statusMessages = enumOf(/status_message: null \| \(([^)]+)\)/);
const instanceStates = enumOf(/InstanceState: ([^;]+);/);
const actionsIn = (types: string) =>
	(types.match(/Dotted verb, e\.g\. ([^*]+)\*\//)?.[1] ?? '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
const auditActions = [...new Set([...actionsIn(schema), ...actionsIn(newest)])];

function eachLocale(check: () => void) {
	for (const locale of locales) withLocale(locale, check);
}

describe('iteration 3 copy', () => {
	it('reads the enumerations from the contract', () => {
		expect(approvalActions).toContain('database.query');
		expect(approvalActions).toContain('ledger.adjust');
		expect(databaseStatuses).toContain('sleeping');
		expect(statusMessages).toContain('archive_failing');
		expect(instanceStates).toContain('sleeping');
		expect(auditActions).toContain('workspace_database.access_updated');
		expect(auditActions).toContain('data_api.enabled');
	});

	it('labels every audit action in the contract', () => {
		for (const action of auditActions) {
			expect(LABELLED_ACTIONS, action).toContain(action);
		}
		eachLocale(() => {
			for (const action of auditActions) expect(actionLabel(action), action).not.toBe(action);
		});
	});

	it('labels every approval action, distinctly', () => {
		expect(Object.keys(APPROVAL_ACTION_LABEL).sort()).toEqual([...approvalActions].sort());
		eachLocale(() => {
			const labels = approvalActions.map(approvalActionLabel);
			expect(new Set(labels).size).toBe(labels.length);
		});
	});

	it('names every database status and instance state', () => {
		eachLocale(() => {
			const labels = databaseStatuses.map((s) => databaseStatusView(s as never).label);
			expect(new Set(labels).size).toBe(labels.length);
			for (const state of instanceStates) {
				expect(instanceView(state as never).label, state).not.toBe(state);
			}
		});
	});

	it('has one actionable sentence per status message', () => {
		expect([...STATUS_MESSAGES].sort()).toEqual([...statusMessages].sort());
		eachLocale(() => {
			const texts = statusMessages.map((code) => statusMessageText(code) ?? '');
			expect(new Set(texts).size).toBe(texts.length);
			for (const text of texts) {
				expect(text.length).toBeLessThan(140);
				expect(text).toMatch(/\.$/);
			}
			expect(statusMessageText('brand_new')).toBeTruthy();
			expect(statusMessageText(null)).toBeNull();
		});
	});

	it('says a self-hosted disk that is almost full in its own words (draft code disk_full)', () => {
		eachLocale(() => {
			const text = statusMessageText('disk_full') ?? '';
			expect(text).not.toBe(statusMessageText('brand_new'));
			expect(text).not.toBe(statusMessageText('over_quota'));
			expect(text.length).toBeLessThan(140);
			expect(text).toMatch(/\.$/);
		});
	});

	it('names no server, node or operator on the hosted edition', () => {
		eachLocale(() => {
			for (const code of ['node_down', 'image_pull_failed', 'unschedulable']) {
				const text = statusMessageText(code, true) ?? '';
				expect(text).not.toBe(statusMessageText(code));
				expect(text).not.toMatch(/server|node|operator/i);
				expect(text).toMatch(/\.$/);
			}
			// What is the reader's own to fix reads the same on both.
			expect(statusMessageText('over_quota', true)).toBe(statusMessageText('over_quota'));
		});
	});

	it('labels the database scopes', () => {
		expect(TOKEN_SCOPES).toContain('databases:read');
		eachLocale(() => {
			for (const scope of TOKEN_SCOPES) expect(SCOPE_LABEL[scope]().trim(), scope).not.toBe('');
			expect(SCOPE_LABEL['databases:read']()).not.toBe(SCOPE_LABEL['databases:write']());
		});
	});

	it('has distinct copy for the new problem codes in every language', () => {
		const codes = [
			'variable_managed',
			'database_exists',
			'database_busy',
			'database_not_ready',
			'query_failed',
			'extension_not_allowed',
			'extension_in_use',
			'restore_target_out_of_range',
			'approval_invalid'
		] as const;
		const perLocale = locales.map((locale) =>
			withLocale(locale, () => {
				const unknown = errorMessage('unknown');
				const texts = codes.map((code) => errorMessage(code));
				expect(new Set(texts).size).toBe(codes.length);
				for (const text of texts) expect(text).not.toBe(unknown);
				return texts;
			})
		);
		expect(perLocale[0]).not.toEqual(perLocale[1]);
	});

	it('has our own sentence for each known SQLSTATE', () => {
		eachLocale(() => {
			const texts = KNOWN_SQLSTATES.map(sqlErrorText);
			expect(new Set(texts).size).toBe(texts.length);
		});
	});
});
