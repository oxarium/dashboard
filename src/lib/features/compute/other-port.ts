import { queryClient } from '#lib/api/query-client.js';
import { createQuery, type CreateQueryResult } from '@tanstack/svelte-query';
import type { Deployment } from './api';
import {
	definitionKeys,
	definitionsQuery,
	updateDefinition,
	type ServiceDefinition
} from './definitions-api';

/** What a server says of it: "service `web`: … nothing listens on port 8080, but on 3000". */
const ELSEWHERE = /^service `([^`]+)`.*\bnothing listens on port \d+, but on (\d+)$/;

/** The service of a failed deployment that listens on one other port than its own, and which. */
export function listensElsewhere(
	one: Pick<Deployment, 'status' | 'status_detail'> | undefined
): { service: string; port: number } | null {
	const [, service, port] = (one?.status === 'failed' && one.status_detail?.match(ELSEWHERE)) || [];
	return service && port ? { service, port: Number(port) } : null;
}

/** Nobody answers on its port, or only the app itself: that one and its command are in the project's settings. */
export const isUnheard = (one: Pick<Deployment, 'status_detail'> | undefined) =>
	/\bnothing listens on port \d+|\bport \d+ is open only inside the app/.test(
		one?.status_detail ?? ''
	);

/** An app with a port of its own: found where a deployment says why it failed, and taken with one press. */
export class OtherPort {
	#found: () => ReturnType<typeof listensElsewhere>;
	#project: () => string;
	#services: CreateQueryResult<ServiceDefinition[]>;

	/** `failed` answers a deployment only while its project's settings may be changed. */
	constructor(failed: () => Deployment | undefined) {
		this.#found = () => listensElsewhere(failed());
		this.#project = () => failed()?.project_id ?? '';
		this.#services = createQuery(() => ({
			...definitionsQuery(this.#project()),
			enabled: this.#found() !== null
		}));
	}

	/** Not one whose port the repository's own file names: that is changed there. */
	get #service(): ServiceDefinition | undefined {
		const name = this.#found()?.service;
		return this.#services.data?.find(
			(one) => one.name === name && !one.config_keys_from_file.includes('port')
		);
	}
	get port(): number | null {
		return this.#service ? (this.#found()?.port ?? null) : null;
	}

	async use(): Promise<void> {
		const [service, port] = [this.#service, this.port];
		if (!service || port === null) return;
		await updateDefinition(service.id, { config: { port } });
		await queryClient.invalidateQueries({ queryKey: definitionKeys.list(this.#project()) });
	}
}
