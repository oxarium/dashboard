import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Messages = Record<string, string>;

function load(locale: string): Messages {
	const raw = JSON.parse(
		readFileSync(new URL(`../../../messages/${locale}.json`, import.meta.url), 'utf8')
	) as Record<string, unknown>;
	delete raw.$schema;
	return raw as Messages;
}

const id = load('id');
const en = load('en');
const params = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe('messages', () => {
	it('id and en have the same keys', () => {
		expect(Object.keys(en).sort()).toEqual(Object.keys(id).sort());
	});

	it('every message uses the same parameters in both languages', () => {
		for (const key of Object.keys(id)) {
			expect(params(en[key] ?? ''), key).toEqual(params(id[key] ?? ''));
		}
	});

	it('no message is empty or untranslated placeholder text', () => {
		for (const [key, text] of [...Object.entries(id), ...Object.entries(en)]) {
			expect(text.trim(), key).not.toBe('');
			expect(text, key).not.toMatch(/TODO|FIXME|lorem/i);
		}
	});

	it('keys are snake_case', () => {
		for (const key of Object.keys(id)) expect(key).toMatch(/^[a-z][a-z0-9_]*$/);
	});
});
