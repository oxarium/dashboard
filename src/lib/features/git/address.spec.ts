import { describe, expect, it } from 'vitest';
import { keyProblem, pagesOf, projectName, readAddress, type Address } from './address';

const read = (raw: string): Address => {
	const address = readAddress(raw);
	if (typeof address === 'string') throw new Error(`${raw}: ${address}`);
	return address;
};

describe('the address of a repository', () => {
	// The server's own list (backend `src/git/address.rs`): both have to agree.
	it.each([
		['https://gitlab.com/acme/shop', false, 'gitlab.com', '', 'acme/shop'],
		[' https://GitLab.com/acme/shop.git/ ', false, 'gitlab.com', '', 'acme/shop'],
		['https://git.example.com:3000/acme/shop', false, 'git.example.com', '3000', 'acme/shop'],
		['https://gitlab.com:443/a/b/c/shop', false, 'gitlab.com', '', 'a/b/c/shop'],
		['gitlab.com/acme/shop', false, 'gitlab.com', '', 'acme/shop'],
		['git.example.com:3000/acme/shop', false, 'git.example.com', '3000', 'acme/shop'],
		['git@gitlab.com:acme/shop.git', true, 'gitlab.com', '', 'acme/shop'],
		['git@gitlab.com:/acme/shop.git', true, 'gitlab.com', '', 'acme/shop'],
		['ssh://gitlab.com/acme/shop', true, 'gitlab.com', '', 'acme/shop'],
		['ssh://git@GitLab.com:22/acme/shop', true, 'gitlab.com', '', 'acme/shop'],
		['ssh://git@ssh.github.com:443/acme/shop.git', true, 'ssh.github.com', '443', 'acme/shop'],
		['ssh://forgejo@git.example.com:2222/acme/shop', true, 'git.example.com', '2222', 'acme/shop'],
		[
			'https://dev.azure.com/a/My%20Shop/_git/web',
			false,
			'dev.azure.com',
			'',
			'a/My%20Shop/_git/web'
		],
		['https://git.sr.ht/~acme/shop', false, 'git.sr.ht', '', '~acme/shop'],
		['https://münchen.example/acme/shop', false, 'xn--mnchen-3ya.example', '', 'acme/shop'],
		['https://8.8.8.8/acme/shop', false, '8.8.8.8', '', 'acme/shop'],
		['https://gitlab.com/acme/.git', false, 'gitlab.com', '', 'acme/.git']
	])('%s', (raw, ssh, host, port, name) => {
		expect(readAddress(raw)).toEqual({ ssh, host, port, name });
	});

	it.each([
		['', 'required'],
		['  ', 'required'],
		['shop', 'invalid_format'],
		['https://gitlab.com', 'invalid_format'],
		['https://gitlab.com//shop', 'invalid_format'],
		['https://gitlab.com/acme/shop?x=1', 'invalid_format'],
		['https://gitlab.com/acme/shop#readme', 'invalid_format'],
		['https://gitlab.com/acme/sh op', 'invalid_format'],
		['https://gitlab.com/acme/shop%0a', 'invalid_format'],
		['https://gitlab.com/acme/$(id)', 'invalid_format'],
		['https://localhost/acme/shop', 'invalid_format'],
		['https://git/acme/shop', 'invalid_format'],
		['https://-x.example.com/acme/shop', 'invalid_format'],
		['ssh://-x@gitlab.com/acme/shop', 'invalid_format'],
		['http://gitlab.com/acme/shop', 'invalid_format'],
		['git://gitlab.com/acme/shop', 'invalid_format'],
		['file:///etc/passwd', 'invalid_format'],
		['https://token@gitlab.com/acme/shop', 'credentials_in_url'],
		['https://me:secret@gitlab.com/acme/shop', 'credentials_in_url'],
		['ssh://git:secret@gitlab.com/acme/shop', 'credentials_in_url'],
		['https://127.0.0.1/acme/shop', 'private_address'],
		['https://10.1.2.3:3000/acme/shop', 'private_address'],
		['https://2130706433/acme/shop', 'private_address'],
		['ssh://git@192.168.1.2/acme/shop', 'private_address'],
		['ssh://git@[::1]/acme/shop', 'private_address'],
		[`https://gitlab.com/${'a'.repeat(500)}`, 'too_long']
	])('refuses %s', (raw, problem) => {
		expect(readAddress(raw)).toBe(problem);
	});

	it('names the project after the repository', () => {
		expect(projectName(read('git@gitlab.com:acme/tools/shop.git'))).toBe('shop');
		expect(projectName(read('https://dev.azure.com/acme/My%20Shop'))).toBe('My Shop');
	});

	it('asks for the SSH address where only its owner knows the port', () => {
		expect(keyProblem(read('https://git.example.com:3000/acme/shop'))).toBe('ssh_address_required');
		expect(keyProblem(read('https://git.example.com/acme/shop'))).toBeNull();
		expect(keyProblem(read('ssh://git@git.example.com:2222/acme/shop'))).toBeNull();
	});

	it('knows where the large hosts take a key and a webhook', () => {
		expect(pagesOf('ssh://git@github.com/acme/shop.git')).toEqual({
			label: 'GitHub',
			repository: 'https://github.com/acme/shop',
			keys: 'https://github.com/acme/shop/settings/keys/new',
			hooks: 'https://github.com/acme/shop/settings/hooks/new'
		});
		expect(pagesOf('https://git.example.com:3000/acme/shop')?.hooks).toBe(
			'https://git.example.com:3000/acme/shop'
		);
		// The port of SSH says nothing about the one of its web page.
		expect(pagesOf('ssh://git@git.example.com:2222/acme/shop')?.repository).toBe(
			'https://git.example.com/acme/shop'
		);
		expect(pagesOf('javascript:alert(1)')).toBeNull();
	});
});
