import { m } from '#lib/paraglide/messages.js';
import type {
	ClosedReason,
	DataApiAdvice,
	DataApiEnvironment,
	DataApiObject,
	ObjectState
} from './api';

type Word = { label: () => string; dot: string };

/** Each environment's API, in a word and a dot (state always has a word). */
export const ENV_STATE: Record<DataApiEnvironment['state'], Word> = {
	on: { label: m.data_api_state_on, dot: 'dot text-moss' },
	preparing: { label: m.data_api_state_preparing, dot: 'dot text-amber' },
	failed: { label: m.data_api_state_failed, dot: 'dot text-red' },
	off: { label: m.data_api_state_off, dot: 'dot dot-hollow text-gray-9' },
	no_database: { label: m.data_api_state_no_database, dot: 'dot dot-hollow text-gray-9' }
};

/** What the API's two roles may do with a table: open, open and empty, or closed. */
export const OBJECT_STATE: Record<ObjectState, Word> = {
	open: { label: m.data_api_object_open, dot: 'dot text-moss' },
	no_policy: { label: m.data_api_object_no_policy, dot: 'dot text-amber' },
	closed: { label: m.data_api_object_closed, dot: 'dot dot-hollow text-gray-9' }
};

export const CLOSED_REASON: Record<ClosedReason, () => string> = {
	rls_off: m.data_api_reason_rls_off,
	revoked: m.data_api_reason_revoked,
	not_security_invoker: m.data_api_reason_not_security_invoker,
	not_switched_on: m.data_api_reason_not_switched_on,
	search_path_not_fixed: m.data_api_reason_search_path_not_fixed,
	kind_not_supported: m.data_api_reason_kind_not_supported
};

/** How an open object's reason reads where it differs from the closed one's. */
const OPEN_REASON: Partial<Record<ClosedReason, () => string>> = {
	rls_off: m.data_api_open_reason_rls_off
};

/** Open although it should be closed (`open_against_rules` in the advice). */
export function isUnprotected(object: Pick<DataApiObject, 'state' | 'reason'>): boolean {
	return object.state === 'open' && !!object.reason;
}

/** The state's dot; red for an object open without protection. */
export function objectStateDot(object: Pick<DataApiObject, 'state' | 'reason'>): string {
	return isUnprotected(object) ? 'dot text-red' : OBJECT_STATE[object.state].dot;
}

/** "Closed: RLS off", "Open", "No policy", "Open without protection: RLS is off": the state with its reason. */
export function objectStateText(object: Pick<DataApiObject, 'state' | 'reason'>): string {
	if (object.state === 'open' && object.reason) {
		const reason = OPEN_REASON[object.reason] ?? CLOSED_REASON[object.reason];
		return m.data_api_object_open_unprotected({ reason: reason() });
	}
	const word = OBJECT_STATE[object.state].label();
	return object.state === 'closed' && object.reason
		? `${word}: ${CLOSED_REASON[object.reason]()}`
		: word;
}

export const ADVICE_LEVEL: Record<DataApiAdvice['level'], Word> = {
	error: { label: m.data_api_level_error, dot: 'dot text-red' },
	warning: { label: m.data_api_level_warning, dot: 'dot text-amber' },
	info: { label: m.data_api_level_info, dot: 'dot dot-hollow text-gray-9' }
};

const RULE: Record<DataApiAdvice['rule'], (column: string) => string> = {
	open_against_rules: () => m.data_api_rule_open_against_rules(),
	policy_always_true: () => m.data_api_rule_policy_always_true(),
	policy_reads_user_metadata: () => m.data_api_rule_policy_reads_user_metadata(),
	policy_calls_auth_per_row: () => m.data_api_rule_policy_calls_auth_per_row(),
	policy_without_role: () => m.data_api_rule_policy_without_role(),
	policy_column_without_index: (column) => m.data_api_rule_policy_column_without_index({ column }),
	no_policy_for_server: () => m.data_api_rule_no_policy_for_server(),
	table_without_rls: () => m.data_api_rule_table_without_rls(),
	view_skips_rls: () => m.data_api_rule_view_skips_rls(),
	function_skips_rls: () => m.data_api_rule_function_skips_rls(),
	constraint_tells_existence: () => m.data_api_rule_constraint_tells_existence(),
	partition_without_rls: () => m.data_api_rule_partition_without_rls()
};

export const adviceText = (advice: DataApiAdvice) => RULE[advice.rule](advice.column ?? '');
