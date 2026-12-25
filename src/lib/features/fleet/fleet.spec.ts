import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { withLocale } from '#lib/i18n/test-locale.js';
import { locales } from '#lib/paraglide/runtime.js';
import type { FleetNode } from '#lib/api/types.js';
import { actionLabel, auditDetail, auditReason } from '#lib/features/audit/actions.js';
import { LIVE, documentVisible, live, liveInterval } from './live';
import { clock, defaultPool, findJoinedNode, knownIds, secondsLeft } from './join';
import {
	drainProgress,
	healthView,
	instanceView,
	nodeActions,
	removeBlocker,
	statusView,
	unschedulableText
} from './status';
import { bytes, bytesOf, bytesToMib, cores, coresOf, mibToBytes, percent } from './units';
import { emptyWorkloadForm, formFieldFor, formFromWorkload, specFromForm } from './workload-form';

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

describe('live polling', () => {
	it('polls while the page is visible and stops entirely when hidden', () => {
		let visible = true;
		const interval = liveInterval(LIVE.nodes, () => visible);
		expect(interval()).toBe(5_000);
		visible = false;
		expect(interval()).toBe(false);
		visible = true;
		expect(interval()).toBe(5_000);
	});

	it('uses the agreed periods: servers 5 s, overview 10 s', () => {
		expect(LIVE.nodes).toBe(5_000);
		expect(LIVE.node).toBe(5_000);
		expect(LIVE.overview).toBe(10_000);
	});

	it('never polls in the background and keeps data fresh just under the period', () => {
		const options = live(LIVE.overview, () => true);
		expect(options.refetchIntervalInBackground).toBe(false);
		expect(options.refetchOnWindowFocus).toBe(true);
		expect(options.staleTime).toBeGreaterThan(0);
		expect(options.staleTime).toBeLessThan(LIVE.overview);
		expect(options.refetchInterval()).toBe(10_000);
	});

	it('treats a missing document (tests, workers) as visible', () => {
		expect(documentVisible()).toBe(true);
	});
});

describe('units', () => {
	it('shows millicores as cores', () => {
		withLocale('en', () => {
			expect(cores(4000)).toBe('4');
			expect(cores(1500)).toBe('1.5');
			expect(cores(250)).toBe('0.25');
			expect(coresOf(1500, 8000)).toBe('1.5 / 8');
		});
		withLocale('id', () => expect(cores(1500)).toBe('1,5'));
	});

	it('shows binary sizes with at most one decimal', () => {
		withLocale('en', () => {
			expect(bytes(0)).toBe('0 B');
			expect(bytes(512 * MIB)).toBe('512 MiB');
			expect(bytes(1.5 * GIB)).toBe('1.5 GiB');
			expect(bytes(16 * GIB)).toBe('16 GiB');
			expect(bytes(1023.99 * MIB)).toBe('1 GiB');
			expect(bytes(200 * GIB)).toBe('200 GiB');
		});
		withLocale('id', () => expect(bytes(1.5 * GIB)).toBe('1,5 GiB'));
	});

	it('pairs used and total compactly', () => {
		withLocale('en', () => {
			expect(bytesOf(3 * GIB, 16 * GIB)).toBe('3 / 16 GiB');
			expect(bytesOf(512 * MIB, 16 * GIB)).toBe('512 MiB / 16 GiB');
			expect(bytesOf(0, 16 * GIB)).toBe('0 B / 16 GiB');
		});
	});

	it('computes safe percentages and MiB conversions', () => {
		expect(percent(1, 4)).toBe(25);
		expect(percent(5, 0)).toBe(0);
		expect(percent(Number.NaN, 4)).toBe(0);
		expect(percent(1e9, 1)).toBe(999);
		expect(mibToBytes(256)).toBe(256 * MIB);
		expect(bytesToMib(512 * MIB)).toBe(512);
	});
});

describe('status', () => {
	it.each(locales)('labels every state in %s', (locale) => {
		withLocale(locale, () => {
			for (const h of ['healthy', 'suspect', 'down', 'unknown'] as const)
				expect(healthView(h).label).not.toBe('');
			for (const s of ['joining', 'ready', 'cordoned', 'draining', 'removed'] as const)
				expect(statusView(s).label).not.toBe('');
			expect(instanceView('lost').tone).toBe('danger');
			expect(healthView('down').tone).toBe('danger');
		});
	});

	it('allows removing only drained or down servers, and says why not', () => {
		expect(removeBlocker({ status: 'draining', health: 'healthy', drained: true })).toBeNull();
		expect(removeBlocker({ status: 'ready', health: 'down', drained: false })).toBeNull();
		expect(removeBlocker({ status: 'ready', health: 'healthy', drained: false })).toBeTruthy();
		expect(removeBlocker({ status: 'draining', health: 'healthy', drained: false })).toBeTruthy();
		expect(removeBlocker({ status: 'removed', health: 'unknown', drained: true })).toBeTruthy();
	});

	it('offers the actions that fit the state', () => {
		expect(nodeActions({ status: 'ready' })).toEqual({
			cordon: true,
			uncordon: false,
			drain: true
		});
		expect(nodeActions({ status: 'draining' })).toEqual({
			cordon: false,
			uncordon: true,
			drain: false
		});
		expect(drainProgress(2, 4)).toBe(50);
		expect(drainProgress(0, 0)).toBe(100);
	});
});

describe('unschedulable reasons', () => {
	/** Codes enumerated by the contract (read from the types of its draft). */
	function contractReasons(): string[] {
		const schema = readFileSync(new URL('../../api/schema-draft.d.ts', import.meta.url), 'utf8');
		const union = schema.match(/unschedulable_reason: null \| \(([^)]+)\)/)?.[1] ?? '';
		return [...union.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
	}

	it('has the contract codes', () => {
		expect(contractReasons()).toEqual([
			'no_nodes_in_pool',
			'no_ready_nodes',
			'insufficient_memory',
			'insufficient_cpu',
			'not_enough_nodes_to_spread',
			'agent_too_old'
		]);
	});

	it.each(locales)('explains every code in one actionable line in %s', (locale) => {
		withLocale(locale, () => {
			const generic = unschedulableText('something_new', 'compute');
			const texts = contractReasons().map((code) => unschedulableText(code, 'compute'));
			for (const text of texts) {
				expect(text).toContain('compute');
				expect(text).not.toBe(generic);
				expect(text).not.toMatch(/[{}]/);
				expect(text.length).toBeLessThan(120);
			}
			expect(new Set(texts).size).toBe(texts.length);
			expect(generic).not.toBe('');
		});
	});

	it('differs between languages', () => {
		for (const code of contractReasons()) {
			const id = withLocale('id', () => unschedulableText(code, 'edge'));
			const en = withLocale('en', () => unschedulableText(code, 'edge'));
			expect(id, code).not.toBe(en);
		}
	});
});

describe('add server', () => {
	const stuck = {
		pool: 'edge' as const,
		status: { placed: 1, running: 1, unschedulable_reason: 'insufficient_memory' as const }
	};
	const fine = {
		pool: 'compute' as const,
		status: { placed: 1, running: 1, unschedulable_reason: null }
	};

	it('preselects the requested pool, then a stuck pool, then system for the first server', () => {
		expect(defaultPool('db-free', [stuck], 3)).toBe('db-free');
		expect(defaultPool('nonsense', [fine, stuck], 3)).toBe('edge');
		expect(defaultPool(null, [], 0)).toBe('system');
		expect(defaultPool(null, [fine], 4)).toBe('compute');
	});

	it('recognises the server that joined with the command', () => {
		const node = (id: string, pool: FleetNode['pool'], joined: string) =>
			({ id, pool, status: 'joining', joined_at: joined }) as FleetNode;
		const token = { pool: 'compute' as const, created_at: '2026-12-11T10:00:00Z' };
		const known = knownIds([{ id: 'a' }]);
		expect(
			findJoinedNode([node('a', 'compute', '2026-12-11T10:01:00Z')], known, token)
		).toBeUndefined();
		expect(
			findJoinedNode([node('b', 'edge', '2026-12-11T10:01:00Z')], known, token)
		).toBeUndefined();
		expect(
			findJoinedNode([node('c', 'compute', '2026-12-10T10:00:00Z')], known, token)
		).toBeUndefined();
		expect(findJoinedNode([node('d', 'compute', '2026-12-11T10:01:00Z')], known, token)?.id).toBe(
			'd'
		);
	});

	it('counts down', () => {
		expect(secondsLeft('2026-12-11T10:15:00Z', Date.parse('2026-12-11T10:00:00Z'))).toBe(900);
		expect(secondsLeft('2026-12-11T10:00:00Z', Date.parse('2026-12-11T10:05:00Z'))).toBe(0);
		expect(clock(845)).toBe('14:05');
		expect(clock(3720)).toBe('1:02:00');
	});
});

describe('workload form', () => {
	it('builds a spec from one-item-per-line fields', () => {
		const result = specFromForm({
			...emptyWorkloadForm('edge'),
			name: 'ingress',
			image: 'ghcr.io/oxarium/ingress:0.2.0',
			command: '/bin/ingress\n',
			args: '--listen\n:443 with space',
			env: 'LOG_LEVEL=info\nGREETING=a=b',
			ports: 'http:80\nhttps: 443',
			healthPath: '/healthz',
			healthPort: '80'
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.spec.command).toEqual(['/bin/ingress']);
		expect(result.spec.args).toEqual(['--listen', ':443 with space']);
		expect(result.spec.env).toEqual({ LOG_LEVEL: 'info', GREETING: 'a=b' });
		expect(result.spec.ports).toEqual([
			{ name: 'http', container_port: 80, protocol: 'tcp' },
			{ name: 'https', container_port: 443, protocol: 'tcp' }
		]);
		expect(result.spec.resources).toEqual({ cpu_millis: 250, memory_bytes: 256 * MIB });
		expect(result.spec.health?.http_path).toBe('/healthz');
	});

	it('reports each wrong field', () => {
		const result = specFromForm({
			...emptyWorkloadForm(),
			name: 'Bad Name',
			image: '',
			replicas: 101,
			cpuMillis: 5,
			memoryMib: 4,
			env: 'not an assignment',
			ports: 'http:99999',
			healthPath: 'healthz',
			healthPort: 'x'
		});
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(Object.keys(result.errors).sort()).toEqual(
			[
				'cpuMillis',
				'env',
				'healthPath',
				'healthPort',
				'image',
				'memoryMib',
				'name',
				'ports',
				'replicas'
			].sort()
		);
	});

	it('round-trips an existing workload and maps server field names', () => {
		const spec = specFromForm({
			...emptyWorkloadForm(),
			name: 'x',
			image: 'nginx',
			ports: 'http:80'
		});
		if (!spec.ok) throw new Error('spec');
		const form = formFromWorkload({
			id: '1',
			name: 'x',
			pool: 'system',
			replicas: 2,
			generation: 1,
			spec: spec.spec,
			status: { placed: 2, running: 2, unschedulable_reason: null },
			created_at: '',
			updated_at: ''
		});
		expect(form.ports).toBe('http:80');
		expect(form.memoryMib).toBe(256);
		expect(formFieldFor('spec.resources.cpu_millis')).toBe('cpuMillis');
		expect(formFieldFor('spec.health.port')).toBe('healthPort');
		expect(formFieldFor('spec.image')).toBe('image');
		expect(formFieldFor('whatever')).toBeUndefined();
	});

	it('keeps operator-only fields it does not edit (the DB router)', () => {
		const base = specFromForm({ ...emptyWorkloadForm('edge'), name: 'db-router', image: 'r' });
		if (!base.ok) throw new Error('spec');
		const hostPorts = [{ port: 5432, interface: 'overlay' as const, allow_from: ['10.96.0.0/12'] }];
		const form = formFromWorkload({
			id: '1',
			name: 'db-router',
			pool: 'edge',
			replicas: 1,
			generation: 1,
			spec: { ...base.spec, identity: 'db-router', network: 'host', host_ports: hostPorts },
			status: { placed: 1, running: 1, unschedulable_reason: null },
			created_at: '',
			updated_at: ''
		});
		const again = specFromForm({ ...form, replicas: 2 }, { checkName: false });
		expect(again.ok).toBe(true);
		if (!again.ok) return;
		expect(again.spec.identity).toBe('db-router');
		expect(again.spec.network).toBe('host');
		expect(again.spec.host_ports).toEqual(hostPorts);
		expect(base.spec.identity).toBeNull();
		expect(base.spec.network).toBe('bridge');
	});
});

describe('instance audit', () => {
	const ACTIONS = [
		'node.joined',
		'node.cordoned',
		'node.uncordoned',
		'node.draining',
		'node.removed',
		'join_token.created',
		'join_token.revoked',
		'workload.created',
		'workload.updated',
		'workload.deleted',
		'instance.restart_requested',
		'operator.granted',
		'operator.revoked'
	];

	it.each(locales)('names every fleet action in %s', (locale) => {
		withLocale(locale, () => {
			for (const action of ACTIONS) expect(actionLabel(action)).not.toBe(action);
		});
	});

	it('shows the stated reason and non-secret details', () => {
		expect(auditReason({ metadata: { reason: '  rotate key  ' } })).toBe('rotate key');
		expect(auditReason({ metadata: { reason: 3 } })).toBeNull();
		expect(auditDetail({ metadata: { pool: 'edge', from: 1, to: 3 } })).toBe('edge, 1 → 3');
	});

	it('names no plan on a self-hosted server', () => {
		const created = { metadata: { environment: 'production', ref: 'k3f9', tier: 'free' } };
		expect(auditDetail(created)).toBe('production, k3f9, free');
		expect(auditDetail(created, false)).toBe('production, k3f9');
	});
});
