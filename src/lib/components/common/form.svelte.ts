import { tick } from 'svelte';
import { toApiError, type ApiError } from '#lib/api/errors.js';
import { failureOf } from '#lib/api/failure.js';
import { onceMfaEnabled } from '#lib/features/account/mfa.js';
import { sessionPanel } from '#lib/features/auth/session-panel.svelte.js';

/**
 * Small state holder for forms: pending flag, one form-level message and per-field messages.
 * Input is never cleared on failure; focus moves to the first invalid field.
 */
export class FormController {
	pending = $state(false);
	error = $state<string | undefined>();
	/** The message is about something that is not broken (no connection, a wait, a role). */
	calm = $state(false);
	fields = $state<Record<string, string>>({});
	#form: () => HTMLFormElement | null | undefined;
	#stopMfaWatch: (() => void) | undefined;

	constructor(form: () => HTMLFormElement | null | undefined = () => undefined) {
		this.#form = form;
	}

	/**
	 * Runs one submission. While it is pending, further calls are ignored (double submit).
	 * The pending flag is released before focus moves, so the form is usable again the moment
	 * the error is on screen.
	 */
	async run(
		action: () => Promise<void>,
		options: {
			onError?: (error: ApiError) => boolean | void;
			/** The server nests this form's fields under a key (`sender.` for `sender.smtp_host`). */
			fieldPrefix?: string;
		} = {}
	): Promise<boolean> {
		if (this.pending) return false;
		this.pending = true;
		this.error = undefined;
		this.calm = false;
		this.fields = {};
		this.#stopMfaWatch?.();
		let failed = false;
		try {
			await action();
			return true;
		} catch (thrown) {
			failed = true;
			const error = toApiError(thrown);
			const handled = options.onError?.(error) === true;
			if (!handled) {
				const failure = failureOf(error);
				if (Object.keys(error.fields).length > 0)
					this.fields = unprefixed(error.fields, options.fieldPrefix);
				// The session ended: the sign-in panel over the page says so, and the form waits
				// underneath as it was.
				else if (failure.way !== 'sign_in' || !sessionPanel.installed) this.error = error.message;
				this.calm = failure.calm;
				if (error.code === 'mfa_setup_required') this.#clearWhenMfaEnabled(error.message);
			}
			return false;
		} finally {
			this.pending = false;
			if (failed && !(await this.focusFirstInvalid())) this.#surfaceUnshownFields();
		}
	}

	/**
	 * The server named a field this form does not render (a header, a nested key): say it at the
	 * top instead of failing silently.
	 */
	#surfaceUnshownFields(): void {
		const first = Object.values(this.fields)[0];
		if (first && !this.error) this.error = first;
	}

	/** "Turn on two-step verification first" is stale once it is on; drop it then. */
	#clearWhenMfaEnabled(message: string): void {
		this.#stopMfaWatch = onceMfaEnabled(() => {
			if (this.error === message) this.error = undefined;
		});
	}

	setFields(fields: Record<string, string>): boolean {
		this.fields = fields;
		this.error = undefined;
		const invalid = Object.keys(fields).length > 0;
		if (invalid) void this.focusFirstInvalid();
		return !invalid;
	}

	clear(field: string): void {
		if (field in this.fields) {
			const { [field]: _removed, ...rest } = this.fields;
			void _removed;
			this.fields = rest;
		}
	}

	/** Focuses the first field marked invalid; false when the form shows none. */
	async focusFirstInvalid(): Promise<boolean> {
		await tick();
		const form = this.#form();
		const target = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
		target?.focus();
		return target != null;
	}
}

function unprefixed(
	fields: Record<string, string>,
	prefix: string | undefined
): Record<string, string> {
	if (!prefix) return fields;
	return Object.fromEntries(
		Object.entries(fields).map(([key, message]) => [
			key.startsWith(prefix) ? key.slice(prefix.length) : key,
			message
		])
	);
}
