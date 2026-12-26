import { describe, expect, it } from 'vitest';
import { commandLine, visible } from './command';

describe('commandLine', () => {
	it('leaves plain words alone', () => {
		expect(commandLine(['php', 'artisan', 'migrate', '--force'])).toBe(
			'php artisan migrate --force'
		);
		expect(commandLine(['wp', 'option', 'get', 'home', '--path=/var/www/html'])).toBe(
			'wp option get home --path=/var/www/html'
		);
	});

	it('shows where a word begins and ends', () => {
		expect(commandLine(['sh', '-c', 'rm -rf /srv && echo done'])).toBe(
			"sh -c 'rm -rf /srv && echo done'"
		);
		expect(commandLine(['echo', "it's", ''])).toBe(`echo 'it'\\''s' ''`);
		expect(commandLine(['sh', '-c', 'one\ntwo'])).toBe("sh -c 'one\ntwo'");
	});
});

describe('visible', () => {
	it('leaves alone what can be read', () => {
		const text = "select 'é, 日本, 👍' as a,\n\tb from c";
		expect(visible(text)).toBe(text);
	});

	it('writes out what hides, or looks like a space', () => {
		expect(visible('rm \u202e/tmp\u202c')).toBe('rm \\u{202e}/tmp\\u{202c}');
		expect(visible('a\u200bb\u00a0c\r\u{e0041}')).toBe('a\\u{200b}b\\u{a0}c\\u{d}\\u{e0041}');
	});
});
