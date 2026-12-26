import { describe, expect, it } from 'vitest';
import { withLocale } from '#lib/i18n/test-locale.js';
import { describeAgent } from './account/agent';
import { ACTION_FILTERS, actionLabel } from './audit/actions';
import { ENVIRONMENT_NAME } from './environments/api';
import { assignableRoles, roleLabel } from './members/roles';
import { DEFAULT_SCOPES, DEPLOY_SCOPES, SCOPE_LABEL, scopeSet } from './tokens/scopes';
import { normalizeKey, VARIABLE_KEY } from './variables/api';

describe('variables', () => {
	it.each([
		['database url', 'DATABASE_URL'],
		['api.key', 'API_KEY'],
		['redis-host', 'REDIS_HOST'],
		['Already_OK', 'ALREADY_OK'],
		['emoji€', 'EMOJI€']
	])('normalizeKey(%s) = %s', (input, expected) => {
		expect(normalizeKey(input)).toBe(expected);
	});

	it.each(['DATABASE_URL', '_PRIVATE', 'A', 'X1', 'http_proxy', 'A'.repeat(128)])(
		'accepts %s',
		(key) => {
			expect(VARIABLE_KEY.test(key)).toBe(true);
		}
	);

	it.each(['', '1ABC', 'WITH SPACE', 'DASH-ED', 'A'.repeat(129)])('rejects %s', (key) => {
		expect(VARIABLE_KEY.test(key)).toBe(false);
	});
});

describe('environments', () => {
	it.each(['production', 'staging', 'pr-42', '1st'])('accepts %s', (name) => {
		expect(ENVIRONMENT_NAME.test(name)).toBe(true);
	});

	it.each(['', '-dev', 'Prod', 'with space', 'a'.repeat(41)])('rejects %s', (name) => {
		expect(ENVIRONMENT_NAME.test(name)).toBe(false);
	});
});

describe('roles', () => {
	it('only owners can hand out owner', () => {
		expect(assignableRoles('owner')).toContain('owner');
		expect(assignableRoles('admin')).not.toContain('owner');
		expect(assignableRoles(undefined)).not.toContain('owner');
	});

	it('labels every role', () => {
		for (const role of assignableRoles('owner')) expect(roleLabel(role)).not.toBe('');
	});
});

describe('tokens', () => {
	it('defaults to read-only scopes', () => {
		expect(DEFAULT_SCOPES.every((scope) => scope.endsWith(':read'))).toBe(true);
		for (const label of Object.values(SCOPE_LABEL)) expect(label()).not.toBe('');
	});

	it('knows the sets it offers, in any order, and no set for any other choice', () => {
		// Without it the registry refuses the image `oxa deploy` pushes.
		expect(DEPLOY_SCOPES).toContain('deployments:write');
		expect(scopeSet([...DEPLOY_SCOPES].reverse())).toBe('deploy');
		expect(scopeSet(DEFAULT_SCOPES)).toBe('read');
		expect(scopeSet([...DEFAULT_SCOPES, 'logs:read'])).toBeNull();
		expect(scopeSet([])).toBeNull();
	});
});

describe('audit actions', () => {
	// Action names emitted by the backend (the contract does not enumerate them).
	const BACKEND_ACTIONS = [
		'account.login',
		'account.login_failed',
		'account.mfa_enabled',
		'account.mfa_disabled',
		'account.password_changed',
		'approval.approved',
		'approval.rejected',
		'approval.requested',
		'environment.created',
		'environment.deleted',
		'member.invitation_revoked',
		'member.invited',
		'member.joined',
		'member.removed',
		'member.role_changed',
		'project.created',
		'project.deleted',
		'project.renamed',
		'token.created',
		'token.revoked',
		'token.used_first',
		'variable.set',
		'variable.deleted',
		'workspace.created',
		'workspace.deleted',
		'workspace.renamed'
	];

	it.each(BACKEND_ACTIONS)('labels %s', (action) => {
		expect(actionLabel(action)).not.toBe(action);
	});

	it('shows unknown actions as-is', () => {
		expect(actionLabel('something.new')).toBe('something.new');
	});

	it('every action falls under a filter prefix', () => {
		for (const action of BACKEND_ACTIONS) {
			expect(
				ACTION_FILTERS.some((filter) => action.startsWith(filter.value)),
				action
			).toBe(true);
		}
	});
});

describe('describeAgent', () => {
	const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
	const chrome =
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
	const edge =
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0';

	it('names browser and system', () => {
		withLocale('en', () => {
			expect(describeAgent(firefox)).toContain('Firefox');
			expect(describeAgent(firefox)).toContain('Linux');
			expect(describeAgent(chrome)).toContain('Chrome');
			expect(describeAgent(chrome)).toContain('macOS');
			expect(describeAgent(edge)).toContain('Edge');
			expect(describeAgent(edge)).toContain('Windows');
		});
	});

	it('handles missing or odd agents', () => {
		expect(describeAgent(null)).not.toBe('');
		expect(describeAgent('curl/8.0')).toBe('curl');
		expect(describeAgent('x'.repeat(200))).toHaveLength(60);
	});
});
