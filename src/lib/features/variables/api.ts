import { api, draftApi, unwrap, unwrapWithStatus } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { Approval, Variable } from '#lib/api/types.js';
import { queryOptions } from '@tanstack/svelte-query';

export const variablesQuery = (environmentId: string) =>
	queryOptions({
		queryKey: keys.variables(environmentId),
		queryFn: async (): Promise<Variable[]> =>
			(
				await unwrap(
					api.GET('/v1/environments/{environment_id}/variables', {
						params: { path: { environment_id: environmentId } }
					})
				)
			).data
	});

/** 200 means applied; 202 means the change is held until an owner/admin approves it. */
export type VariableChange =
	{ kind: 'applied'; variable?: Variable } | { kind: 'pending'; approval: Approval };

/** `build`: builds see it too. Without a value only that changes, without it a variable keeps it. */
export async function setVariable(
	environmentId: string,
	key: string,
	change: { value?: string; build?: boolean }
): Promise<VariableChange> {
	const { status, data } = await unwrapWithStatus(
		draftApi.PUT('/v1/environments/{environment_id}/variables/{key}', {
			params: { path: { environment_id: environmentId, key } },
			body: change
		})
	);
	if (status === 202) return { kind: 'pending', approval: data as Approval };
	return { kind: 'applied', variable: data as Variable };
}

export async function deleteVariable(environmentId: string, key: string): Promise<VariableChange> {
	const { status, data } = await unwrapWithStatus(
		api.DELETE('/v1/environments/{environment_id}/variables/{key}', {
			params: { path: { environment_id: environmentId, key } }
		})
	);
	if (status === 202) return { kind: 'pending', approval: data };
	return { kind: 'applied' };
}

/** Same rule as the contract path parameter. An app's compose file may name small letters. */
export const VARIABLE_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
export const VARIABLE_VALUE_MAX = 32768;

/**
 * What begins like this stands in the pages that visitors get, so a new one is seen by builds
 * without anybody saying so (contract compute.md, "Which variables a build sees").
 */
const PUBLIC =
	/^(?:NEXT_PUBLIC|VITE|PUBLIC|NUXT_PUBLIC|REACT_APP|GATSBY|EXPO_PUBLIC|NG_APP|VUE_APP)_/;
export const isPublicKey = (key: string): boolean => PUBLIC.test(key);

/**
 * Applied while typing: uppercase, and spaces/dots/dashes become underscores
 * ("database url" -> "DATABASE_URL"). Anything else stays visible so validation can point at it.
 */
export function normalizeKey(input: string): string {
	return input.toUpperCase().replace(/[\s.-]/g, '_');
}
