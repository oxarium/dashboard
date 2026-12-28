import { describe, expect, it } from 'vitest';
import { TOKEN_SCOPES } from '#lib/api/types.js';
import {
	AGENT_SCOPES,
	DEPLOY_SCOPES,
	SCOPE_AREAS,
	SCOPE_LABEL,
	SCOPE_SETS,
	scopeSet,
	toggleScope
} from './scopes';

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

	it('a server without sandboxes has the same sets without their permission', () => {
		const known = (scope: (typeof TOKEN_SCOPES)[number]) => scope !== 'sandboxes:run';
		expect(scopeSet(AGENT_SCOPES.filter(known), known)).toBe('agent');
		expect(scopeSet(AGENT_SCOPES, known)).toBeNull();
		expect(scopeSet(DEPLOY_SCOPES, known)).toBe('deploy');
	});

	it('the areas hold every permission once', () => {
		const shown = SCOPE_AREAS.flatMap((a) => [a.read, a.change]).filter((s) => s !== null);
		expect([...shown].sort()).toEqual([...TOKEN_SCOPES].sort());
		expect(new Set(shown).size).toBe(shown.length);
	});

	it('changing an area reads it too', () => {
		expect(toggleScope([], 'databases:write', true).sort()).toEqual([
			'databases:read',
			'databases:write'
		]);
		expect(toggleScope(['databases:read', 'databases:write'], 'databases:read', false)).toEqual([]);
		expect(toggleScope(['databases:read', 'databases:write'], 'databases:write', false)).toEqual([
			'databases:read'
		]);
		expect(toggleScope([], 'logs:read', true)).toEqual(['logs:read']);
	});

	it("an agent's set deploys and reads, and changes nothing else", () => {
		expect(AGENT_SCOPES).toEqual(expect.arrayContaining(DEPLOY_SCOPES));
		const changes = AGENT_SCOPES.filter((s) => s.endsWith(':write'));
		expect(changes).toEqual(['deployments:write']);
		// A sandbox gets nothing of the project.
		expect(AGENT_SCOPES).toContain('sandboxes:run');
		expect(AGENT_SCOPES).not.toContain('billing:read');
		// A list of customers' addresses is nothing an agent needs by default.
		expect(AGENT_SCOPES).not.toContain('auth:read');
		expect(AGENT_SCOPES).toContain('databases:read');
	});
});
