import { describe, expect, it } from 'vitest';
import { gitSource, imagesSource } from './deploy-source';

const DIGEST = 'ghcr.io/acme/web@sha256:' + 'ab'.repeat(32);

describe('gitSource', () => {
	it('reads forty hex characters as a commit and anything else as a branch', () => {
		const sha = '0123456789abcdef0123456789abcdef01234567';
		expect(gitSource(` ${sha} `)).toEqual({ type: 'git', sha });
		expect(gitSource('feature/cart-v2')).toEqual({ type: 'git', branch: 'feature/cart-v2' });
		// A short hash is not a commit the API takes: it is sent as a branch name.
		expect(gitSource('0123abc')).toEqual({ type: 'git', branch: '0123abc' });
		// The production branch, whatever it is called.
		expect(gitSource('  ')).toEqual({ type: 'git' });
	});

	it('refuses an empty field and names git would refuse', () => {
		for (const bad of ['my branch', 'a..b', '-x', 'main/', 'x.lock', 'a:b', 'x'.repeat(256)])
			expect(gitSource(bad), bad).toBe('ref_invalid');
	});
});

describe('imagesSource', () => {
	it('sends only the services that were filled in', () => {
		expect(imagesSource({ web: ` ${DIGEST} `, worker: '' })).toEqual({
			type: 'images',
			images: { web: DIGEST }
		});
	});

	it('marks a tag, and asks for at least one image', () => {
		expect(imagesSource({ web: 'ghcr.io/acme/web:latest', worker: DIGEST })).toEqual({
			fields: { web: 'image_invalid' }
		});
		expect(imagesSource({ web: '', worker: ' ' })).toEqual({
			fields: { web: 'required', worker: 'required' }
		});
	});
});
