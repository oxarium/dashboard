import { describe, expect, it } from 'vitest';
import { TOKEN_SCOPES } from '#lib/api/types.js';
import { DEPLOY_SCOPES, SCOPE_LABEL, SCOPE_SETS, scopeSet } from './scopes';

describe('token permissions', () => {
	// `SCOPE_LABEL` names every scope of the contract, or it does not compile.
	it('the form offers every one there is', () => {
		expect([...TOKEN_SCOPES].sort()).toEqual(Object.keys(SCOPE_LABEL).sort());
	});

	it('a set is recognised in any order, and only when it is exactly that', () => {
		for (const set of SCOPE_SETS) expect(scopeSet([...set.scopes].reverse())).toBe(set.id);
		expect(scopeSet([...DEPLOY_SCOPES, 'audit:read'])).toBeNull();
		expect(scopeSet([])).toBeNull();
	});
});
