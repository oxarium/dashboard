import { m } from '#lib/paraglide/messages.js';
import type { Attribute, AttributeRules, AttributeType, AttributeValue, SignInMethod } from './api';
import type { ValueProblem } from './values';

export const METHOD: Record<SignInMethod, () => string> = {
	google: m.enduser_method_google,
	email_code: m.enduser_method_email_code,
	password: m.enduser_method_password,
	passkey: m.acct_way_passkey
};

export const ATTRIBUTE_TYPE: Record<AttributeType, () => string> = {
	string: m.enduser_attr_type_string,
	number: m.enduser_attr_type_number,
	boolean: m.enduser_attr_type_boolean,
	enum: m.enduser_attr_type_enum,
	date: m.enduser_attr_type_date,
	json: m.enduser_attr_type_json
};

export const SCOPE: Record<Attribute['scope'], () => string> = {
	project: m.enduser_attr_scope_project,
	workspace: m.enduser_attr_scope_workspace
};

export const WRITABLE: Record<Attribute['writable_by'], () => string> = {
	backend: m.enduser_attr_writable_backend,
	user: m.enduser_attr_writable_user
};

/** `#0a8f88`, the only form the API takes for a brand colour. */
export const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

/** A redirect target: an absolute http(s) URL without a fragment (OAuth 2 forbids one). */
export function validRedirect(value: string): boolean {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	if (url.hash || value.includes('#')) return false;
	if (url.protocol === 'https:') return true;
	// Plain http only for a developer's own machine.
	return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

/** Black or white, whichever reads better on the brand colour (WCAG relative luminance). */
export function inkOn(hex: string): '#000000' | '#ffffff' {
	if (!HEX_COLOUR.test(hex)) return '#ffffff';
	const channel = (at: number) => {
		const value = parseInt(hex.slice(at, at + 2), 16) / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
	// Contrast with white is (1.05)/(L+0.05); with black (L+0.05)/0.05. Pick the larger.
	return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? '#ffffff' : '#000000';
}

/** Why a typed value was refused, in words, with the limit it broke. */
export function valueProblemText(problem: ValueProblem, rules: AttributeRules): string {
	switch (problem) {
		case 'number':
			return m.enduser_value_number();
		case 'min':
			return m.enduser_value_min({ min: rules.min ?? 0 });
		case 'max':
			return m.enduser_value_max({ max: rules.max ?? 0 });
		case 'too_long':
			return m.enduser_value_too_long({ count: rules.max_length ?? 0 });
		case 'pattern':
			return m.enduser_value_pattern({ pattern: rules.pattern ?? '' });
		case 'option':
			return m.enduser_value_option();
		case 'date':
			return m.enduser_value_date();
		case 'json':
			return m.enduser_value_json();
		case 'type':
			return m.enduser_value_invalid();
	}
}

/** A stored value as people read it: "Yes", "pro", "—" is the caller's choice for unset. */
export function valueLabel(value: AttributeValue | undefined): string {
	if (value === null || value === undefined) return '';
	if (value === true) return m.enduser_value_yes();
	if (value === false) return m.enduser_value_no();
	return typeof value === 'object' ? JSON.stringify(value) : String(value);
}
