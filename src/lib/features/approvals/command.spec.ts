import { describe, expect, it } from 'vitest';
import { commandLine } from './command';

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
