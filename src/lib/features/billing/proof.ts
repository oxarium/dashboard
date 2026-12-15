import { PUBLIC_API_URL } from '$app/env/public';
import { loadErrorCopy, toApiError } from '#lib/api/errors.js';

/** What the customer may upload as proof of a transfer (the contract's `content_type`). */
export type ProofKind = 'image/jpeg' | 'image/png' | 'application/pdf';

/** The most the platform accepts as a proof; a bigger answer is not one. */
export const PROOF_MAX_BYTES = 5 * 1024 * 1024;

/** The first bytes each kind must start with. The declared type alone is not trusted. */
const SIGNATURE: Record<ProofKind, number[]> = {
	'image/jpeg': [0xff, 0xd8, 0xff],
	'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
	'application/pdf': [0x25, 0x50, 0x44, 0x46]
};

export class ProofError extends Error {
	constructor(readonly reason: 'type' | 'size') {
		super(`proof_${reason}`);
	}
}

/** The kind of a proof file, or null when the bytes are not what the type says they are. */
export function proofKind(contentType: string | null, bytes: Uint8Array): ProofKind | null {
	const declared = (contentType ?? '').split(';')[0].trim().toLowerCase();
	const signature = SIGNATURE[declared as ProofKind] as number[] | undefined;
	if (!signature) return null;
	return signature.every((byte, index) => bytes[index] === byte) ? (declared as ProofKind) : null;
}

export interface Proof {
	kind: ProofKind;
	/** Typed by this module, never by the response: only the three allowed kinds get through. */
	blob: Blob;
}

/**
 * Downloads the proof through the API with the session (`GET …/payments/{id}/proof`), so
 * the page never puts another origin's address into an image. Rejects with an `ApiError` when
 * the server refuses and with a `ProofError` when the file is not a proof it can show.
 */
export function fetchProof(
	projectId: string,
	paymentId: string,
	signal?: AbortSignal
): Promise<Proof> {
	return fetchProofFrom(
		`/v1/projects/${encodeURIComponent(projectId)}/payments/${encodeURIComponent(paymentId)}/proof`,
		signal
	);
}

/** The same, from another API path that streams a proof (the admin console's). */
export async function fetchProofFrom(path: string, signal?: AbortSignal): Promise<Proof> {
	const response = await fetch(`${PUBLIC_API_URL}${path}`, {
		credentials: 'include',
		headers: { accept: 'image/jpeg, image/png, application/pdf' },
		...(signal ? { signal } : {})
	});
	if (!response.ok) {
		const problem: unknown = await response.json().catch(() => undefined);
		await loadErrorCopy();
		throw toApiError(problem, response);
	}
	if (Number(response.headers.get('content-length') ?? 0) > PROOF_MAX_BYTES) {
		throw new ProofError('size');
	}
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.byteLength > PROOF_MAX_BYTES) throw new ProofError('size');
	const kind = proofKind(response.headers.get('content-type'), bytes);
	if (!kind) throw new ProofError('type');
	return { kind, blob: new Blob([bytes], { type: kind }) };
}
