import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	dataApiObjectsQuery,
	hasLimits,
	updateDataApi,
	type DataApi,
	type DataApiSetting
} from './api';
import { changesOf, schemasOpened } from './changes';
import { limitMs, limitText } from './limits';
import { barsOf, milliseconds, spanText, stepText } from './numbers';
import { realtimeQuestion } from './realtime';

vi.mock('$app/env/public', () => ({ PUBLIC_API_URL: 'https://api.example.com' }));

const SETTING: DataApiSetting = {
	enabled: true,
	schemas: ['public'],
	auto_rls: true,
	server_bypasses_rls: true,
	max_rows: 1000,
	anon_exact_count: true,
	realtime: false,
	realtime_private_only: false,
	anon_timeout_ms: 3000,
	user_timeout_ms: 8000,
	server_timeout_ms: 8000
};
const now = (over: Partial<DataApi> = {}) =>
	({ project_id: 'p1', environments: [], ...SETTING, ...over }) as unknown as DataApi;

beforeEach(() => overwriteGetLocale(() => 'en'));

describe('time limits of the Data API', () => {
	it('are entered in seconds and sent in milliseconds, from 1 to 60 s', () => {
		expect(['1', '2.5', 8, '60'].map(limitMs)).toEqual([1000, 2500, 8000, 60_000]);
		expect(['', 'abc', '0.9', 0, -3, 61].map(limitMs)).toEqual(Array<undefined>(6).fill(undefined));
		expect([3000, 2500].map(limitText)).toEqual(['3 s', '2.5 s']);
	});

	it('are missing on a server from before them', () => {
		expect(hasLimits(now())).toBe(true);
		expect(hasLimits(now({ anon_timeout_ms: undefined }))).toBe(false);
		expect(hasLimits(undefined)).toBe(false);
	});
});

describe('what a request of the Data API changes', () => {
	const said = (was: DataApi, asked: DataApiSetting) =>
		changesOf(was, asked).map(({ label, from, to }) => [label, from, to]);

	it('names each setting that differs, as it is and as it will be', () => {
		expect(
			said(now({ server_timeout_ms: 2500 }), {
				...SETTING,
				schemas: ['public', 'api'],
				max_rows: 5000,
				anon_exact_count: false,
				anon_timeout_ms: 10_000
			})
		).toEqual([
			['Schemas', 'public', 'public, api'],
			['Rows per request', '1,000', '5,000'],
			['Exact counts for anonymous callers', 'On', 'Off'],
			['Time limit per request: Not signed in', '3 s', '10 s'],
			['Time limit per request: Secret key', '2.5 s', '8 s']
		]);
		expect(said(now(), SETTING)).toEqual([]);
	});

	it('says what realtime lets everybody do, and nothing when it is switched off', () => {
		const on = { ...SETTING, realtime: true };
		expect(changesOf(now(), on)).toEqual([
			{
				field: 'realtime',
				label: 'Realtime',
				from: 'Off',
				to: 'On',
				risk: 'Anyone with the publishable key can join any public channel, listen and send.'
			}
		]);
		expect(changesOf(now({ realtime: true }), SETTING)).toEqual([
			{ field: 'realtime', label: 'Realtime', from: 'On', to: 'Off' }
		]);
	});

	it('says it as well when public channels are allowed again, and not where they stay closed', () => {
		const only = { ...SETTING, realtime: true, realtime_private_only: true };
		const label = 'Private channels only';
		expect(changesOf(now(only), { ...only, realtime_private_only: false })).toEqual([
			{
				field: 'realtime_private_only',
				label,
				from: 'On',
				to: 'Off',
				risk: 'Anyone with the publishable key can join any public channel, listen and send.'
			}
		]);
		expect(changesOf(now(), only)).toEqual([
			{ field: 'realtime', label: 'Realtime', from: 'Off', to: 'On' },
			{ field: 'realtime_private_only', label, from: 'Off', to: 'On' }
		]);
		// The dialog of the switch itself says who can join, by the setting as it is.
		expect(realtimeQuestion({ realtime: true }, false).body).toContain('any public channel');
		expect(realtimeQuestion({ realtime: true }, true).body).not.toContain('any public channel');
	});

	it('says what a switch-on opens, also where it stays as it is', () => {
		const off = now({ enabled: false, server_bypasses_rls: null });
		expect(changesOf(off, SETTING)).toEqual([
			{ field: 'schemas', label: 'Schemas', from: undefined, to: 'public' },
			{
				field: 'server_bypasses_rls',
				label: 'App server skips RLS',
				from: undefined,
				to: 'On',
				risk: 'If your server keeps customers apart with RLS, their rows will mix.'
			}
		]);
		// Switched off: the title says it all.
		expect(changesOf(now(), { ...SETTING, enabled: false })).toEqual([]);
	});

	it('opens every schema with the switch, afterwards only a new one', () => {
		const asked = { ...SETTING, schemas: ['public', 'api'] };
		expect(schemasOpened(now({ enabled: false }), asked)).toEqual(['public', 'api']);
		expect(schemasOpened(now(), asked)).toEqual(['api']);
		expect(schemasOpened(now(), SETTING)).toEqual([]);
		expect(schemasOpened(now(), { ...asked, enabled: false })).toEqual([]);
	});
});

describe('numbers of the Data API', () => {
	const at = (points: number, step_s: number) =>
		Array.from({ length: points }, (_, i) => new Date(i * step_s * 1000).toISOString());

	it('adds counts up to at most sixty bars, counted back from the newest', () => {
		const day = { at: at(144, 600), step_s: 600 as const };
		const bars = barsOf(day, [null, null, null, 5, null, 1, ...Array<number>(138).fill(2)]);
		expect(bars.step_s).toBe(1800);
		expect(bars.points).toHaveLength(48);
		// Nothing was counted in the first half hour, which is not the same as a count of zero.
		expect(bars.points.slice(0, 3)).toEqual([
			{ at: day.at[0], value: null },
			{ at: day.at[3], value: 6 },
			{ at: day.at[6], value: 6 }
		]);
		const month = { at: at(720, 3600), step_s: 3600 as const };
		expect(barsOf(month, Array<number>(720).fill(1))).toMatchObject({ step_s: 12 * 3600 });
		const hour = { at: at(60, 60), step_s: 60 as const };
		expect(barsOf(hour, Array<number>(60).fill(1)).points).toHaveLength(60);
	});

	it('are written as people read them', () => {
		expect([7, 1000, 1240].map(milliseconds)).toEqual(['7 ms', '1 s', '1.2 s']);
		expect([60, 1800, 3600, 10_800].map((s) => stepText(s, 'en-GB'))).toEqual([
			'minute',
			'30 minutes',
			'hour',
			'3 hours'
		]);
		expect([60, 1800, 3600, 10_800].map((s) => stepText(s, 'id-ID'))).toEqual([
			'menit',
			'30 menit',
			'jam',
			'3 jam'
		]);
		const time = '2026-12-25T10:30:00Z';
		expect(spanText(1800, false, 'en-GB')(time)).toMatch(/^\d\d:\d\d\s*–\s*\d\d:\d\d$/);
		expect(spanText(10_800, true, 'en-GB')(time)).toMatch(/\d\d? Dec/);
	});
});

describe('requests to the Data API settings', () => {
	let calls: { url: string; init: RequestInit }[];
	beforeEach(() => {
		calls = [];
		vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
			calls.push({ url, init });
			return Promise.resolve(
				new Response(JSON.stringify({ data: [] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			);
		});
	});
	afterEach(() => vi.unstubAllGlobals());
	const sent = () => JSON.parse(calls.at(-1)?.init.body as string) as Partial<DataApiSetting>;

	it('sends what stays, and no time limits to a server that has none', async () => {
		await updateDataApi('p1', now(), { anon_timeout_ms: 10_000 });
		expect(sent()).toEqual({
			auto_rls: true,
			max_rows: 1000,
			anon_exact_count: true,
			anon_timeout_ms: 10_000,
			user_timeout_ms: 8000,
			server_timeout_ms: 8000
		});
		const old = now({
			anon_timeout_ms: undefined,
			user_timeout_ms: undefined,
			server_timeout_ms: undefined
		});
		await updateDataApi('p1', old, { enabled: false });
		expect(sent()).toEqual({
			auto_rls: true,
			max_rows: 1000,
			anon_exact_count: true,
			enabled: false
		});
	});

	it('names the schemas in one value, as the contract writes a list', async () => {
		const { queryFn } = dataApiObjectsQuery('p1', 'e1', ['public', 'api']);
		await (queryFn as () => Promise<unknown>)();
		const url = new URL(calls[0].url);
		expect(url.pathname).toBe('/v1/projects/p1/data-api/objects');
		expect(url.searchParams.getAll('schemas')).toEqual(['public,api']);
	});
});
