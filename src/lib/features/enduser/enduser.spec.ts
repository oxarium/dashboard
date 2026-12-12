import { describe, expect, it } from 'vitest';
import { ATTRIBUTE_NAME } from './api';
import { HEX_COLOUR, inkOn, validRedirect } from './labels';

describe('validRedirect', () => {
	it('accepts https addresses', () => {
		expect(validRedirect('https://app.example.com/auth/callback')).toBe(true);
		expect(validRedirect('https://app.example.com/cb?next=%2Fhome')).toBe(true);
	});
	it('accepts plain http only on the developer machine', () => {
		expect(validRedirect('http://localhost:5173/callback')).toBe(true);
		expect(validRedirect('http://127.0.0.1:3000/cb')).toBe(true);
		expect(validRedirect('http://app.example.com/cb')).toBe(false);
	});
	it('rejects fragments, other schemes and relative paths', () => {
		expect(validRedirect('https://app.example.com/cb#token')).toBe(false);
		expect(validRedirect('https://app.example.com/cb#')).toBe(false);
		expect(validRedirect('javascript:alert(1)')).toBe(false);
		expect(validRedirect('myapp://callback')).toBe(false);
		expect(validRedirect('/auth/callback')).toBe(false);
		expect(validRedirect('')).toBe(false);
	});
});

describe('brand colour', () => {
	it('takes six-digit hex only', () => {
		expect(HEX_COLOUR.test('#0a8f88')).toBe(true);
		expect(HEX_COLOUR.test('#0A8F88')).toBe(true);
		for (const bad of ['#fff', 'red', '0a8f88', '#0a8f88ff', '#0a8f8g'])
			expect(HEX_COLOUR.test(bad)).toBe(false);
	});
	it('puts white on dark colours and black on light ones', () => {
		expect(inkOn('#0b7a75')).toBe('#ffffff');
		expect(inkOn('#000000')).toBe('#ffffff');
		expect(inkOn('#ffd60a')).toBe('#000000');
		expect(inkOn('#ffffff')).toBe('#000000');
	});
	it('falls back to white for something that is not a colour yet', () => {
		expect(inkOn('#12')).toBe('#ffffff');
	});
});

describe('attribute names', () => {
	it('are lowercase identifiers of at most 40 characters', () => {
		expect(ATTRIBUTE_NAME.test('plan')).toBe(true);
		expect(ATTRIBUTE_NAME.test('referral_code_2')).toBe(true);
		expect(ATTRIBUTE_NAME.test('a'.repeat(40))).toBe(true);
		for (const bad of ['', 'Plan', '2fa', '_x', 'has space', 'a'.repeat(41)])
			expect(ATTRIBUTE_NAME.test(bad)).toBe(false);
	});
});
