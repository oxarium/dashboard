import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { eventText, maybeAStrangers, type AccountEvent, type SecondStep } from './accounts';

beforeEach(() => overwriteGetLocale(() => 'en'));

const event = (over: Partial<AccountEvent>): AccountEvent => ({
	id: 'e',
	kind: 'password_ended',
	at: '2026-12-26T14:00:00Z',
	...over
});

describe('what happened to an account', () => {
	it('names the proof only where there was one', () => {
		expect(eventText(event({ way: 'google' }))).toContain('proved it with Google');
		// With a second step that an admin reset, and with "That was not me".
		for (const by of ['admin', 'user'] as const)
			expect(eventText(event({ by }))).toBe('Password removed');
	});

	it('says what the owner called not theirs, and when that was', () => {
		const said = eventText(
			event({
				kind: 'not_me',
				by: 'user',
				about: 'password_changed',
				changed_at: '2026-12-25T09:30:00Z'
			})
		);
		expect(said).toMatch(/^Reported “That was not me”: password changed, .*25/);
	});

	it('says so when the mail was about something outside this project', () => {
		expect(
			eventText(event({ kind: 'not_me', by: 'user', changed_at: '2026-12-25T09:30:00Z' }))
		).toBe('Reported “That was not me” outside this project');
	});
});

describe("an authenticator app that may be a stranger's", () => {
	const app = (created_at: string, kind: SecondStep['kind'] = 'totp'): SecondStep => ({
		id: 'f',
		kind,
		name: null,
		set_by: 'user',
		created_at,
		last_used_at: null,
		codes_left: null,
		before_proof: false
	});
	const pressed = (about: NonNullable<AccountEvent['about']>) => [
		event({
			kind: 'not_me',
			at: '2026-12-26T14:00:00Z',
			about,
			changed_at: '2026-12-25T09:30:00.250Z'
		})
	];

	it('came between the change and the press', () => {
		const events = pressed('password_changed');
		expect(maybeAStrangers(app('2026-12-25T09:30:00.250Z'), events)).toBe(true);
		expect(maybeAStrangers(app('2026-12-26T13:59:59Z'), events)).toBe(true);
	});

	it('is the one that the mail was about, which was started before it was confirmed', () => {
		const started = app('2026-12-25T09:28:00Z');
		expect(maybeAStrangers(started, pressed('authenticator_added'))).toBe(true);
		expect(maybeAStrangers(started, pressed('password_changed'))).toBe(false);
	});

	it("is the owner's own from before the change or after the press", () => {
		const events = pressed('authenticator_added');
		expect(maybeAStrangers(app('2026-12-25T09:20:00Z'), events)).toBe(false);
		expect(maybeAStrangers(app('2026-12-26T14:00:01Z'), events)).toBe(false);
	});

	it('is never the recovery codes, which the press takes away, nor without a press', () => {
		const at = '2026-12-26T10:00:00Z';
		expect(maybeAStrangers(app(at, 'recovery_code'), pressed('password_changed'))).toBe(false);
		expect(maybeAStrangers(app(at), [event({ kind: 'password_ended' })])).toBe(false);
	});
});
