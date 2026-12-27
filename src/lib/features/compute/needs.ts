// What a repository needs beside its code (contract compute.md): the builder reads it from the code,
// the server makes what nobody has to be asked for, and the rest is offered where it belongs.
import type { components } from '#lib/api/schema-draft.js';
import type { Variable } from '#lib/api/types.js';
import type { Deployment } from './api';

export type DeploymentNeeds = components['schemas']['DeploymentNeeds'];
type AddonSlug = DeploymentNeeds['addons'][number]['slug'];

/** As their makers write them. */
const ADDON: Record<AddonSlug, string> = { redis: 'Redis', mysql: 'MySQL', mongodb: 'MongoDB' };

/**
 * What the environment's code needs, as the newest build has read it. One that failed before it was
 * built says only what it missed itself, and images from elsewhere say nothing.
 */
export function newestNeeds(
	deployments: readonly Pick<Deployment, 'needs' | 'source' | 'status'>[]
): DeploymentNeeds | null {
	for (const one of deployments) {
		if (one.needs && one.needs.build.length === 0) return one.needs;
		const built = one.source.type === 'git' || one.source.type === 'upload';
		if (built && one.status === 'ready') return null;
	}
	return null;
}

/** What says where a service is. Its port or its user alone leads nowhere. */
const LEADS: ReadonlySet<string> = new Set(['host', 'url', 'direct_url']);

/** What of it is still missing, by the variables that the environment has by now. */
export function lacking(
	needs: DeploymentNeeds | null,
	variables: readonly Pick<Variable, 'key'>[]
) {
	const there = new Set(variables.map((one) => one.key));
	return {
		addons: (needs?.addons ?? [])
			.filter(
				(one) =>
					!Object.entries(one.variables).some(([key, part]) => LEADS.has(part) && there.has(key))
			)
			.map(({ slug }) => ({ slug, name: ADDON[slug] })),
		variables: (needs?.variables ?? []).filter((one) => !there.has(one.key))
	};
}
