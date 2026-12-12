// What an attribute may hold (PRD AT-01: type, default, validation). The same rules run in the
// dashboard's forms and in the development mock; the API has the last word.
import type { Attribute, AttributeRules, AttributeValue } from './api';

export type ValueProblem =
	'number' | 'min' | 'max' | 'too_long' | 'pattern' | 'option' | 'date' | 'json' | 'type';

type Typed = Pick<Attribute, 'type' | 'validation'>;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function realDate(value: string): boolean {
	if (!DATE.test(value)) return false;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** A person's pattern must not break the form: an invalid one matches nothing. */
export function safePattern(pattern: string): RegExp | null {
	try {
		return new RegExp(`^(?:${pattern})$`, 'u');
	} catch {
		return null;
	}
}

/** Why a stored value does not fit the attribute, or `undefined` when it does. `null` = unset. */
export function valueProblem(attribute: Typed, value: AttributeValue): ValueProblem | undefined {
	if (value === null) return undefined;
	const rules = attribute.validation;
	switch (attribute.type) {
		case 'string': {
			if (typeof value !== 'string') return 'type';
			if (rules.max_length !== undefined && [...value].length > rules.max_length) return 'too_long';
			if (rules.pattern && !safePattern(rules.pattern)?.test(value)) return 'pattern';
			return undefined;
		}
		case 'number': {
			if (typeof value !== 'number' || !Number.isFinite(value)) return 'number';
			if (rules.min !== undefined && value < rules.min) return 'min';
			if (rules.max !== undefined && value > rules.max) return 'max';
			return undefined;
		}
		case 'boolean':
			return typeof value === 'boolean' ? undefined : 'type';
		case 'enum':
			return typeof value === 'string' && (rules.options ?? []).includes(value)
				? undefined
				: 'option';
		case 'date':
			return typeof value === 'string' && realDate(value) ? undefined : 'date';
		case 'json':
			return undefined;
	}
}

export type Parsed = { ok: true; value: AttributeValue } | { ok: false; problem: ValueProblem };

/** What a person typed, as the value to store. Nothing typed clears the value. */
export function parseValue(attribute: Typed, raw: string): Parsed {
	const text = attribute.type === 'string' ? raw : raw.trim();
	if (text === '') return { ok: true, value: null };
	let value: AttributeValue = text;
	if (attribute.type === 'number') {
		// "12,5" is how half of our users write it.
		const number = Number(text.replace(',', '.'));
		if (!/^-?\d+([.,]\d+)?$/.test(text) || !Number.isFinite(number)) {
			return { ok: false, problem: 'number' };
		}
		value = number;
	} else if (attribute.type === 'boolean') {
		if (text !== 'true' && text !== 'false') return { ok: false, problem: 'type' };
		value = text === 'true';
	} else if (attribute.type === 'json') {
		try {
			value = JSON.parse(text) as AttributeValue;
		} catch {
			return { ok: false, problem: 'json' };
		}
	}
	const problem = valueProblem(attribute, value);
	return problem ? { ok: false, problem } : { ok: true, value };
}

/** The value as it is typed and shown. */
export function valueText(value: AttributeValue | undefined): string {
	if (value === null || value === undefined) return '';
	return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** "pro, team", "0–100", "≤ 80": the limits in a few characters, or nothing. */
export function rulesText(type: Attribute['type'], rules: AttributeRules): string {
	if (type === 'enum') return (rules.options ?? []).join(', ');
	if (type === 'number') {
		if (rules.min !== undefined && rules.max !== undefined) return `${rules.min}–${rules.max}`;
		if (rules.min !== undefined) return `≥ ${rules.min}`;
		if (rules.max !== undefined) return `≤ ${rules.max}`;
	}
	if (type === 'string') {
		return [rules.max_length !== undefined ? `≤ ${rules.max_length}` : '', rules.pattern ?? '']
			.filter(Boolean)
			.join(' · ');
	}
	return '';
}

/** "free, Pro ,pro" → ["free", "Pro", "pro"] minus blanks and repeats. */
export function parseOptions(raw: string): string[] {
	return [
		...new Set(
			raw
				.split(/[,\n]/)
				.map((option) => option.trim())
				.filter(Boolean)
		)
	];
}

/** The rules that apply to a type, from what the form holds; the rest is dropped. */
export function rulesFor(
	type: Attribute['type'],
	form: { options: string; min: string; max: string; maxLength: string; pattern: string }
): { ok: true; rules: AttributeRules } | { ok: false; field: string; problem: ValueProblem } {
	const number = (raw: string) => (raw.trim() === '' ? undefined : Number(raw.replace(',', '.')));
	if (type === 'enum') {
		const options = parseOptions(form.options);
		return options.length > 0
			? { ok: true, rules: { options } }
			: { ok: false, field: 'options', problem: 'option' };
	}
	if (type === 'number') {
		const min = number(form.min);
		const max = number(form.max);
		if (min !== undefined && !Number.isFinite(min))
			return { ok: false, field: 'min', problem: 'number' };
		if (max !== undefined && !Number.isFinite(max))
			return { ok: false, field: 'max', problem: 'number' };
		if (min !== undefined && max !== undefined && min > max)
			return { ok: false, field: 'max', problem: 'min' };
		return {
			ok: true,
			rules: { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) }
		};
	}
	if (type === 'string') {
		const length = number(form.maxLength);
		if (length !== undefined && (!Number.isInteger(length) || length < 1 || length > 10_000)) {
			return { ok: false, field: 'max_length', problem: 'number' };
		}
		const pattern = form.pattern.trim();
		if (pattern && !safePattern(pattern))
			return { ok: false, field: 'pattern', problem: 'pattern' };
		return {
			ok: true,
			rules: {
				...(length !== undefined ? { max_length: length } : {}),
				...(pattern ? { pattern } : {})
			}
		};
	}
	return { ok: true, rules: {} };
}
