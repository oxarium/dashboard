import { readdirSync, readFileSync } from 'node:fs';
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

	// A build does not type-check: a call to a message that is missing compiles to
	// `(void 0)()` and throws while rendering (the 17b demo's project pages, built
	// mid-change, failed this way).
	it('every m.<key>() in the app has a message', () => {
		const src = new URL('../../', import.meta.url);
		const files = (readdirSync(src, { recursive: true }) as string[]).filter(
			(f) => /\.(ts|svelte)$/.test(f) && !f.startsWith('lib/paraglide') && !f.includes('.spec.')
		);
		const missing = new Set<string>();
		let calls = 0;
		for (const file of files) {
			const code = readFileSync(new URL(file, src), 'utf8');
			if (!code.includes("from '#lib/paraglide/messages.js'")) continue;
			for (const [, key] of code.matchAll(/\bm\.([a-z][a-z0-9_]*)\(/g)) {
				calls++;
				if (!(key in en) || !(key in id)) missing.add(`${file}: ${key}`);
			}
		}
		expect(calls, 'the scan found the message calls').toBeGreaterThan(500);
		expect([...missing]).toEqual([]);
	});

	it('keys are snake_case', () => {
		for (const key of Object.keys(id)) expect(key).toMatch(/^[a-z][a-z0-9_]*$/);
	});
});
