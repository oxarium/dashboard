import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '#lib/api/errors.js';
import { PROOF_MAX_BYTES, ProofError, fetchProof, proofKind } from './proof';

vi.mock('$app/env/public', () => ({ PUBLIC_API_URL: 'https://api.example.com' }));

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0];
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31];
const SVG = [...new TextEncoder().encode('<svg onload="alert(1)">')];

function answer(body: number[] | string, init: ResponseInit) {
	const data = typeof body === 'string' ? body : new Uint8Array(body);
	vi.stubGlobal(
		'fetch',
		vi.fn(() => Promise.resolve(new Response(data, init)))
	);
}

afterEach(() => vi.unstubAllGlobals());

describe('proofKind', () => {
	it('accepts the three kinds when the bytes match the type', () => {
		expect(proofKind('image/png', new Uint8Array(PNG))).toBe('image/png');
		expect(proofKind('image/jpeg', new Uint8Array(JPEG))).toBe('image/jpeg');
		expect(proofKind('application/pdf; charset=binary', new Uint8Array(PDF))).toBe(
			'application/pdf'
		);
	});

	it('refuses other types, even when they claim to be an image', () => {
		expect(proofKind('image/svg+xml', new Uint8Array(SVG))).toBeNull();
		expect(proofKind('text/html', new Uint8Array(PNG))).toBeNull();
		expect(proofKind(null, new Uint8Array(PNG))).toBeNull();
	});

	it('refuses bytes that are not what the type says', () => {
		expect(proofKind('image/png', new Uint8Array(SVG))).toBeNull();
		expect(proofKind('image/jpeg', new Uint8Array(PNG))).toBeNull();
		expect(proofKind('image/png', new Uint8Array([]))).toBeNull();
	});
});

describe('fetchProof', () => {
	it('asks the API with the session and types the blob itself', async () => {
		answer(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
		const proof = await fetchProof('p 1', 'pay/1');
		expect(proof.kind).toBe('image/png');
		expect(proof.blob.type).toBe('image/png');
		expect(proof.blob.size).toBe(PNG.length);
		const [url, init] = vi.mocked(fetch).mock.calls[0]!;
		expect(url).toBe('https://api.example.com/v1/projects/p%201/payments/pay%2F1/proof/file');
		expect(init?.credentials).toBe('include');
	});

	it('refuses a file that is not a proof', async () => {
		answer(SVG, { status: 200, headers: { 'content-type': 'image/png' } });
		await expect(fetchProof('p', 'x')).rejects.toMatchObject({ reason: 'type' });
	});

	it('refuses a file that is too large before reading it', async () => {
		answer(PNG, {
			status: 200,
			headers: { 'content-type': 'image/png', 'content-length': String(PROOF_MAX_BYTES + 1) }
		});
		await expect(fetchProof('p', 'x')).rejects.toBeInstanceOf(ProofError);
	});

	it('passes the server refusal on as an ApiError', async () => {
		answer(JSON.stringify({ status: 404, code: 'not_found', title: 'Not found' }), {
			status: 404,
			headers: { 'content-type': 'application/problem+json' }
		});
		const error = await fetchProof('p', 'x').catch((thrown: unknown) => thrown);
		expect(error).toBeInstanceOf(ApiError);
		expect((error as ApiError).status).toBe(404);
	});
});
