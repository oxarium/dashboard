import { describe, expect, it } from 'vitest';
import type { Attribute, AttributeValue } from './api';
import { parseOptions, parseValue, rulesFor, rulesText, valueProblem, valueText } from './values';

const of = (type: Attribute['type'], validation: Attribute['validation'] = {}) => ({
	type,
	validation
});
const EMPTY = { options: '', min: '', max: '', maxLength: '', pattern: '' };

describe('parseValue', () => {
	it('clears the value when nothing is typed', () => {
		for (const type of ['string', 'number', 'boolean', 'enum', 'date', 'json'] as const) {
			expect(parseValue(of(type), '')).toEqual({ ok: true, value: null });
		}
		expect(parseValue(of('number'), '   ')).toEqual({ ok: true, value: null });
	});

	it('keeps text as typed, within its limits', () => {
		expect(parseValue(of('string'), ' Ayu ')).toEqual({ ok: true, value: ' Ayu ' });
		expect(parseValue(of('string', { max_length: 3 }), 'abcd')).toEqual({
			ok: false,
			problem: 'too_long'
		});
		// Length counts characters, not UTF-16 units.
		expect(parseValue(of('string', { max_length: 2 }), '👍👍').ok).toBe(true);
		const phone = of('string', { pattern: '\\+?[0-9]{8,15}' });
		expect(parseValue(phone, '+6281234567890').ok).toBe(true);
		// The whole value must match, not a part of it.
		expect(parseValue(phone, 'call +6281234567890')).toEqual({ ok: false, problem: 'pattern' });
	});

	it('reads numbers with a point or a comma', () => {
		expect(parseValue(of('number'), '12')).toEqual({ ok: true, value: 12 });
		expect(parseValue(of('number'), '-0.5')).toEqual({ ok: true, value: -0.5 });
		expect(parseValue(of('number'), '12,5')).toEqual({ ok: true, value: 12.5 });
		for (const bad of ['abc', '1e3', '1.2.3', '0x10', 'Infinity', '--1']) {
			expect(parseValue(of('number'), bad)).toEqual({ ok: false, problem: 'number' });
		}
		const seats = of('number', { min: 1, max: 50 });
		expect(parseValue(seats, '0')).toEqual({ ok: false, problem: 'min' });
		expect(parseValue(seats, '51')).toEqual({ ok: false, problem: 'max' });
		expect(parseValue(seats, '50').ok).toBe(true);
	});

	it('reads yes/no, choices, dates and JSON', () => {
		expect(parseValue(of('boolean'), 'true')).toEqual({ ok: true, value: true });
		expect(parseValue(of('boolean'), 'false')).toEqual({ ok: true, value: false });
		expect(parseValue(of('boolean'), 'yes').ok).toBe(false);
		const plan = of('enum', { options: ['free', 'pro'] });
		expect(parseValue(plan, 'pro')).toEqual({ ok: true, value: 'pro' });
		expect(parseValue(plan, 'team')).toEqual({ ok: false, problem: 'option' });
		expect(parseValue(of('date'), '2026-12-31')).toEqual({ ok: true, value: '2026-12-31' });
		expect(parseValue(of('date'), '2026-02-30')).toEqual({ ok: false, problem: 'date' });
		expect(parseValue(of('date'), '31/12/2026')).toEqual({ ok: false, problem: 'date' });
		expect(parseValue(of('json'), '{"a":[1,true,null]}')).toEqual({
			ok: true,
			value: { a: [1, true, null] }
		});
		expect(parseValue(of('json'), '{a:1}')).toEqual({ ok: false, problem: 'json' });
	});
});

describe('valueProblem', () => {
	it('refuses a value of another type', () => {
		expect(valueProblem(of('string'), 3)).toBe('type');
		expect(valueProblem(of('number'), '3')).toBe('number');
		expect(valueProblem(of('boolean'), 'true')).toBe('type');
		expect(valueProblem(of('enum', { options: ['a'] }), 1)).toBe('option');
		expect(valueProblem(of('date'), 20261231)).toBe('date');
	});
	it('accepts no value for every type', () => {
		expect(valueProblem(of('enum', { options: ['a'] }), null)).toBeUndefined();
	});
	it('matches nothing when the stored pattern is broken', () => {
		expect(valueProblem(of('string', { pattern: '(' }), 'x')).toBe('pattern');
	});
});

describe('valueText', () => {
	it('is what parseValue reads back', () => {
		const samples: [Attribute['type'], AttributeValue][] = [
			['string', 'Ayu'],
			['number', 12.5],
			['boolean', false],
			['date', '2026-12-31'],
			['json', { a: [1, 2] }]
		];
		for (const [type, value] of samples) {
			expect(parseValue(of(type), valueText(value))).toEqual({ ok: true, value });
		}
		expect(valueText(null)).toBe('');
		expect(valueText(undefined)).toBe('');
	});
});

describe('rules', () => {
	it('reads choices, without blanks and repeats', () => {
		expect(parseOptions(' free, pro ,,pro\nteam ')).toEqual(['free', 'pro', 'team']);
		expect(rulesFor('enum', { ...EMPTY, options: 'free, pro' })).toEqual({
			ok: true,
			rules: { options: ['free', 'pro'] }
		});
		expect(rulesFor('enum', EMPTY)).toMatchObject({ ok: false, field: 'options' });
	});

	it('reads number limits and refuses a maximum below the minimum', () => {
		expect(rulesFor('number', { ...EMPTY, min: '1', max: '50' })).toEqual({
			ok: true,
			rules: { min: 1, max: 50 }
		});
		expect(rulesFor('number', { ...EMPTY, min: '0' })).toEqual({ ok: true, rules: { min: 0 } });
		expect(rulesFor('number', { ...EMPTY, min: '5', max: '1' })).toMatchObject({
			ok: false,
			field: 'max',
			problem: 'min'
		});
		expect(rulesFor('number', { ...EMPTY, min: 'x' })).toMatchObject({ ok: false, field: 'min' });
	});

	it('reads text limits and refuses a broken pattern', () => {
		expect(rulesFor('string', { ...EMPTY, maxLength: '80', pattern: '[a-z]+' })).toEqual({
			ok: true,
			rules: { max_length: 80, pattern: '[a-z]+' }
		});
		expect(rulesFor('string', { ...EMPTY, maxLength: '0' })).toMatchObject({
			ok: false,
			field: 'max_length'
		});
		expect(rulesFor('string', { ...EMPTY, pattern: '[a-' })).toMatchObject({
			ok: false,
			field: 'pattern'
		});
	});

	it('drops limits that do not apply to the type', () => {
		expect(rulesFor('boolean', { ...EMPTY, min: '1', options: 'a' })).toEqual({
			ok: true,
			rules: {}
		});
	});

	it('says the limits in a few characters', () => {
		expect(rulesText('enum', { options: ['free', 'pro'] })).toBe('free, pro');
		expect(rulesText('number', { min: 1, max: 50 })).toBe('1–50');
		expect(rulesText('number', { min: 0 })).toBe('≥ 0');
		expect(rulesText('number', { max: 9 })).toBe('≤ 9');
		expect(rulesText('string', { max_length: 16, pattern: '[0-9]+' })).toBe('≤ 16 · [0-9]+');
		expect(rulesText('date', {})).toBe('');
	});
});
