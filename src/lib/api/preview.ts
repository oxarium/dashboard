// Calls for the pillars whose API is not in the contract yet (compute, auth, billing, analytics).
// The shapes are the dashboard's proposal (contract/proposals/dashboard-pillars.md); each pillar
// is only called when `/v1/meta` lists its feature, which today only the development mock does.
// When the contract defines them, these calls move to the typed client (`./client.ts`).
import { PUBLIC_API_URL } from '$app/env/public';
import { toApiError } from './errors';

type Query = Record<string, string | number | undefined>;

async function request<T>(method: string, path: string, query?: Query, body?: unknown): Promise<T> {
	const url = new URL(PUBLIC_API_URL + path, window.location.origin);
	for (const [key, value] of Object.entries(query ?? {})) {
		if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
	}
	let response: Response;
	try {
		response = await globalThis.fetch(url, {
			method,
			credentials: 'include',
			headers: {
				Accept: 'application/json',
				...(body === undefined ? {} : { 'Content-Type': 'application/json' })
			},
			...(body === undefined ? {} : { body: JSON.stringify(body) })
		});
	} catch (error) {
		throw toApiError(error);
	}
	if (response.status === 204) return undefined as T;
	let data: unknown;
	try {
		data = await response.json();
	} catch {
		data = undefined;
	}
	if (!response.ok) throw toApiError(data, response);
	return data as T;
}

export const preview = {
	get: <T>(path: string, query?: Query) => request<T>('GET', path, query),
	post: <T>(path: string, body?: unknown) => request<T>('POST', path, undefined, body ?? {}),
	patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, undefined, body),
	delete: <T = void>(path: string, body?: unknown) => request<T>('DELETE', path, undefined, body)
};

export type Page<T> = { data: T[]; next_cursor: string | null };
