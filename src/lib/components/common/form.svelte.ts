import { tick } from 'svelte';
import { toApiError, type ApiError } from '#lib/api/errors.js';
import { onceMfaEnabled } from '#lib/features/account/mfa.js';

/**
 * Small state holder for forms: pending flag, one form-level message and per-field messages.
 * Input is never cleared on failure; focus moves to the first invalid field.
 */
export class FormController {
	pending = $state(false);
	error = $state<string | undefined>();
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
		options: { onError?: (error: ApiError) => boolean | void } = {}
	): Promise<boolean> {
		if (this.pending) return false;
		this.pending = true;
		this.error = undefined;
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
				if (Object.keys(error.fields).length > 0) this.fields = error.fields;
				else this.error = error.message;
				if (error.code === 'mfa_setup_required') this.#clearWhenMfaEnabled(error.message);
			}
			return false;
		} finally {
			this.pending = false;
			if (failed) await this.focusFirstInvalid();
		}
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

	async focusFirstInvalid(): Promise<void> {
		await tick();
		const form = this.#form();
		const target = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
		target?.focus();
	}
}
