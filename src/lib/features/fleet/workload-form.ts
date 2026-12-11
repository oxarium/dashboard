// System workload form <-> ContainerSpec. Text areas take one item per line, which keeps
// arguments with spaces intact and is easy to paste.
import type { ContainerSpec, Pool, SystemWorkload } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';
import { bytesToMib, mibToBytes } from './units';

export type WorkloadForm = {
	name: string;
	pool: Pool;
	replicas: number;
	image: string;
	command: string;
	args: string;
	env: string;
	cpuMillis: number;
	memoryMib: number;
	ports: string;
	healthPath: string;
	healthPort: string;
	sandbox: ContainerSpec['sandbox'];
	/** Operator-only fields the form does not edit (e.g. the DB router's): kept as they are. */
	service: Pick<ContainerSpec, 'identity' | 'network' | 'host_ports'>;
};

export const MAX_REPLICAS = 100;

export function emptyWorkloadForm(pool: Pool = 'system'): WorkloadForm {
	return {
		name: '',
		pool,
		replicas: 1,
		image: '',
		command: '',
		args: '',
		env: '',
		cpuMillis: 250,
		memoryMib: 256,
		ports: '',
		healthPath: '',
		healthPort: '',
		sandbox: 'runc',
		service: { identity: null, network: 'bridge' }
	};
}

export function formFromWorkload(workload: SystemWorkload): WorkloadForm {
	const spec = workload.spec;
	return {
		name: workload.name,
		pool: workload.pool,
		replicas: workload.replicas,
		image: spec.image,
		command: (spec.command ?? []).join('\n'),
		args: (spec.args ?? []).join('\n'),
		env: Object.entries(spec.env ?? {})
			.map(([key, value]) => `${key}=${value}`)
			.join('\n'),
		cpuMillis: spec.resources.cpu_millis,
		memoryMib: bytesToMib(spec.resources.memory_bytes),
		ports: (spec.ports ?? []).map((p) => `${p.name}:${p.container_port}`).join('\n'),
		healthPath: spec.health?.http_path ?? '',
		healthPort: spec.health ? String(spec.health.port) : '',
		sandbox: spec.sandbox,
		service: {
			identity: spec.identity ?? null,
			network: spec.network ?? 'bridge',
			...(spec.host_ports ? { host_ports: spec.host_ports } : {})
		}
	};
}

const lines = (text: string) =>
	text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);

// Same rules as the contract (CreateSystemWorkloadRequest, ContainerSpec).
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PORT_NAME = /^[a-z][a-z0-9-]{0,14}$/;

function port(value: string): number | null {
	if (!/^\d+$/.test(value)) return null;
	const n = Number(value);
	return n >= 1 && n <= 65535 ? n : null;
}

export type Parsed =
	| { ok: true; spec: ContainerSpec }
	| { ok: false; errors: Partial<Record<keyof WorkloadForm, string>> };

/** Validates the form and builds the spec. Messages are one short line per field. */
export function specFromForm(form: WorkloadForm, { checkName = true } = {}): Parsed {
	const errors: Partial<Record<keyof WorkloadForm, string>> = {};
	if (checkName) {
		if (!form.name.trim()) errors.name = m.field_required();
		else if (!NAME.test(form.name.trim())) errors.name = m.workload_name_format();
	}
	if (!Number.isInteger(form.replicas) || form.replicas < 0 || form.replicas > MAX_REPLICAS)
		errors.replicas = m.workload_replicas_range({ max: MAX_REPLICAS });
	if (!form.image.trim()) errors.image = m.field_required();
	else if (/\s/.test(form.image.trim())) errors.image = m.field_invalid_format();
	if (!Number.isInteger(form.cpuMillis) || form.cpuMillis < 10 || form.cpuMillis > 64_000)
		errors.cpuMillis = m.workload_cpu_range();
	if (!Number.isInteger(form.memoryMib) || form.memoryMib < 8)
		errors.memoryMib = m.workload_memory_min();

	const env: Record<string, string> = {};
	for (const line of lines(form.env)) {
		const at = line.indexOf('=');
		const key = at > 0 ? line.slice(0, at).trim() : '';
		if (!ENV_KEY.test(key)) {
			errors.env = m.workload_env_format({ line: line.slice(0, 40) });
			break;
		}
		env[key] = line.slice(at + 1);
	}

	const ports: NonNullable<ContainerSpec['ports']> = [];
	for (const line of lines(form.ports)) {
		const [name = '', number = ''] = line.split(':').map((part) => part.trim());
		const p = port(number);
		if (!PORT_NAME.test(name) || p === null) {
			errors.ports = m.workload_port_format({ line: line.slice(0, 40) });
			break;
		}
		ports.push({ name, container_port: p, protocol: 'tcp' });
	}

	let health: ContainerSpec['health'] = null;
	const path = form.healthPath.trim();
	const healthPort = form.healthPort.trim();
	if (path || healthPort) {
		const p = port(healthPort);
		if (!path.startsWith('/')) errors.healthPath = m.workload_health_path();
		if (p === null) errors.healthPort = m.workload_port_invalid();
		if (path.startsWith('/') && p !== null)
			health = { http_path: path, port: p, interval_s: 10, timeout_s: 2, failure_threshold: 3 };
	}

	if (Object.keys(errors).length > 0) return { ok: false, errors };
	const command = lines(form.command);
	const args = lines(form.args);
	return {
		ok: true,
		spec: {
			image: form.image.trim(),
			command: command.length > 0 ? command : null,
			args: args.length > 0 ? args : null,
			env,
			resources: { cpu_millis: form.cpuMillis, memory_bytes: mibToBytes(form.memoryMib) },
			ports,
			sandbox: form.sandbox,
			...form.service,
			health
		}
	};
}

/** Server field names (`spec.resources.cpu_millis`, …) mapped onto form fields. */
export function formFieldFor(serverField: string): keyof WorkloadForm | undefined {
	const field = serverField.replace(/^spec\./, '');
	if (field === 'name' || field === 'pool' || field === 'replicas' || field === 'image')
		return field;
	if (field.startsWith('resources.cpu')) return 'cpuMillis';
	if (field.startsWith('resources.memory')) return 'memoryMib';
	if (field.startsWith('command')) return 'command';
	if (field.startsWith('args')) return 'args';
	if (field.startsWith('env')) return 'env';
	if (field.startsWith('ports')) return 'ports';
	if (field.startsWith('health.port')) return 'healthPort';
	if (field.startsWith('health')) return 'healthPath';
	if (field === 'sandbox') return 'sandbox';
	return undefined;
}
