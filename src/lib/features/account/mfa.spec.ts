import { describe, expect, it, vi } from 'vitest';
import {
	mfaEntryRedirect,
	mfaPending,
	notifyMfaEnabled,
	onceMfaEnabled,
	resumeTarget
} from './mfa';

const SECURITY = '/account/security';
const at = (pathname: string, search = '') => ({ pathname, search, hash: '' });
const required = { mfa_required: true, mfa_enabled: false };

describe('mfaPending', () => {
	it('is true only while required and not yet on', () => {
		expect(mfaPending(required)).toBe(true);
		expect(mfaPending({ mfa_required: true, mfa_enabled: true })).toBe(false);
		expect(mfaPending({ mfa_required: false, mfa_enabled: false })).toBe(false);
		expect(mfaPending(undefined)).toBe(false);
	});
});

describe('mfaEntryRedirect', () => {
	it('sends a required account to security, keeping where it was going', () => {
		expect(mfaEntryRedirect(required, at('/w/acme/tokens', '?create=1'), false, SECURITY)).toBe(
			`${SECURITY}?next=${encodeURIComponent('/w/acme/tokens?create=1')}`
		);
	});

	it('does it once per page load, so browsing stays possible', () => {
		expect(mfaEntryRedirect(required, at('/w/acme'), true, SECURITY)).toBeNull();
	});

	it('stays on the security page itself', () => {
		expect(mfaEntryRedirect(required, at(SECURITY), false, SECURITY)).toBeNull();
		expect(mfaEntryRedirect(required, at('/'), false, SECURITY)).toBe(`${SECURITY}?next=%2F`);
	});

	it('leaves everyone else alone', () => {
		const done = { mfa_required: false, mfa_enabled: true };
		expect(mfaEntryRedirect(done, at('/w/acme'), false, SECURITY)).toBeNull();
	});
});

describe('resumeTarget', () => {
	it('returns a safe in-app path', () => {
		expect(resumeTarget('/w/acme/tokens?create=1', SECURITY)).toBe('/w/acme/tokens?create=1');
	});

	it('rejects other origins, protocol-relative paths and the security page', () => {
		expect(resumeTarget('https://evil.example/x', SECURITY)).toBeNull();
		expect(resumeTarget('//evil.example/x', SECURITY)).toBeNull();
		expect(resumeTarget(`${SECURITY}?next=/x`, SECURITY)).toBeNull();
		expect(resumeTarget(null, SECURITY)).toBeNull();
	});
});

describe('onceMfaEnabled', () => {
	it('calls listeners once, when two-step verification is turned on', () => {
		const listener = vi.fn();
		onceMfaEnabled(listener);
		notifyMfaEnabled();
		notifyMfaEnabled();
		expect(listener).toHaveBeenCalledTimes(1);
	});

	it('can be cancelled', () => {
		const listener = vi.fn();
		const cancel = onceMfaEnabled(listener);
		cancel();
		notifyMfaEnabled();
		expect(listener).not.toHaveBeenCalled();
	});
});
