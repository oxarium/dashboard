// Sample schemas and rows served by mock databases (development only). Rows are derived from
// their index with a small hash, so nothing large is stored and every run sees the same data.
// Values follow the contract: numbers for int2/int4/float4/float8, strings for everything else
// (int8, numeric, dates, json, bytea as hex), booleans and null.
import type { QueryValue } from '#lib/api/types.js';
import type { SampleCatalogName } from './db';

export type ColumnType =
	| 'int2'
	| 'int4'
	| 'int8'
	| 'numeric'
	| 'float8'
	| 'bool'
	| 'text'
	| 'citext'
	| 'date'
	| 'timestamptz'
	| 'uuid'
	| 'jsonb'
	| 'bytea';

export type SampleColumn = {
	name: string;
	type: ColumnType;
	nullable: boolean;
	primary_key: boolean;
	default: string | null;
};

export type SampleTable = {
	name: string;
	kind: 'table' | 'view' | 'materialized_view' | 'partitioned_table';
	columns: SampleColumn[];
	rows: number;
	/** Row `i` (0-based). Tables with a primary key yield their rows in key order. */
	row: (i: number) => QueryValue[];
	size_bytes: number | null;
};

export type SampleSchema = { name: string; locked: boolean; tables: SampleTable[] };

// ------------------------------------------------------------------ deterministic values

/** 32-bit hash of two integers (splitmix-like): the "random" source of every sample value. */
export function mix(a: number, b = 0): number {
	let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
	h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
	h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
	return (h ^ (h >>> 16)) >>> 0;
}

const pick = <T>(list: readonly T[], seed: number): T =>
	list[(Math.trunc(seed) >>> 0) % list.length];

/** Sample timestamps start here, so data does not depend on the day the mock runs. */
const BASE = Date.UTC(2026, 9, 1, 8, 0, 0);
const HOUR = 3_600_000;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** Postgres text output for timestamptz in UTC: `2026-12-11 08:15:00+00`. */
export function pgTimestamp(ms: number): string {
	const d = new Date(ms);
	return (
		`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
		`${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+00`
	);
}

export function pgDate(ms: number): string {
	return pgTimestamp(ms).slice(0, 10);
}

/** A time-ordered (v7-like) uuid: increases with `i`, so key order is row order. */
function orderedUuid(i: number, salt: number): string {
	const time = (BASE + i * 3_600_000).toString(16).padStart(12, '0');
	const r = (n: number) =>
		mix(i, salt + n)
			.toString(16)
			.padStart(8, '0');
	const tail = `${r(1)}${r(2)}${r(3)}`;
	return `${time.slice(0, 8)}-${time.slice(8, 12)}-7${tail.slice(0, 3)}-${'89ab'[mix(i, salt) % 4]}${tail.slice(3, 6)}-${tail.slice(6, 18)}`;
}

const money = (cents: number) => (cents / 100).toFixed(2);

const FIRST = [
	'Ayu',
	'Bima',
	'Citra',
	'Dewi',
	'Eko',
	'Fajar',
	'Gita',
	'Hadi',
	'Indah',
	'Joko',
	'Kartika',
	'Lina',
	'Made',
	'Nur',
	'Oki',
	'Putri',
	'Rizky',
	'Sinta',
	'Teguh',
	'Wulan'
] as const;
const LAST = [
	'Santoso',
	'Wijaya',
	'Pratama',
	'Lestari',
	'Saputra',
	'Hidayat',
	'Kusuma',
	'Nugroho',
	'Siregar',
	'Halim'
] as const;
const STATUSES = ['pending', 'paid', 'paid', 'shipped', 'delivered', 'delivered', 'refunded'];
const SKUS = ['TEE-BLK-M', 'TEE-WHT-L', 'MUG-12OZ', 'CAP-NVY', 'BAG-TOTE', 'SOCK-3PK', 'PIN-SET'];
const COLORS = ['black', 'white', 'navy', 'sand', 'olive'];
const SIZES = ['S', 'M', 'L', 'XL'];
const REGIONS = ['Jakarta', 'Bandung', 'Surabaya', 'Medan', 'Makassar', 'Denpasar'];
const EVENT_KINDS = ['page.view', 'cart.add', 'cart.remove', 'checkout.start', 'order.paid'];
const NOTES = [
	'Leave at the front desk.',
	'Gift wrap, no invoice in the box.',
	'Call before delivery: 0812-0000-0000.',
	"Customer asked to combine with yesterday's order."
];

const LOREM =
	'Traffic rose after the campaign email went out at 09:00; most of the lift came from returning ' +
	'customers on mobile. Checkout errors stayed under 0.3 % except for a ten minute window when ' +
	'the payment provider answered slowly. Stock for the black tee ran out in Bandung by noon and ' +
	'orders were routed to Jakarta, which added a day to delivery estimates. ';

function name(i: number): { first: string; last: string } {
	return { first: pick(FIRST, mix(i, 1)), last: pick(LAST, mix(i, 2)) };
}

function column(
	name: string,
	type: ColumnType,
	options: { pk?: boolean; nullable?: boolean; default?: string } = {}
): SampleColumn {
	return {
		name,
		type,
		nullable: options.nullable ?? false,
		primary_key: options.pk ?? false,
		default: options.default ?? null
	};
}

// ------------------------------------------------------------------ tables

function customers(): SampleTable {
	return {
		name: 'customers',
		kind: 'table',
		columns: [
			column('id', 'int8', { pk: true, default: "nextval('customers_id_seq'::regclass)" }),
			column('email', 'citext'),
			column('name', 'text'),
			column('created_at', 'timestamptz', { default: 'now()' })
		],
		rows: 1200,
		row: (i) => {
			const id = i + 1;
			const { first, last } = name(id);
			const local = `${first}.${last}${id}`;
			// citext: a few addresses were typed with capitals.
			const email = id % 50 === 0 ? `${local}@Example.com` : `${local.toLowerCase()}@example.com`;
			return [String(id), email, `${first} ${last}`, pgTimestamp(BASE + id * 1.7 * HOUR)];
		},
		size_bytes: 1200 * 160
	};
}

function orders(): SampleTable {
	return {
		name: 'orders',
		kind: 'table',
		columns: [
			column('id', 'int8', { pk: true, default: "nextval('orders_id_seq'::regclass)" }),
			column('customer_id', 'int8'),
			column('status', 'text', { default: "'pending'::text" }),
			column('total', 'numeric'),
			column('placed_at', 'timestamptz', { default: 'now()' }),
			column('notes', 'text', { nullable: true })
		],
		rows: 2500,
		row: (i) => {
			const id = i + 1;
			const note =
				id % 97 === 0
					? `${pick(NOTES, id)} ${LOREM.repeat(2)}`.trim()
					: id % 5 === 0
						? pick(NOTES, mix(id, 3))
						: null;
			return [
				String(id),
				String((mix(id, 4) % 1200) + 1),
				pick(STATUSES, mix(id, 5)),
				money(5_000 + (mix(id, 6) % 245_000)),
				pgTimestamp(BASE + id * 0.6 * HOUR),
				note
			];
		},
		size_bytes: 2500 * 210
	};
}

/** order_items: 1–3 lines per order; `starts[o]` is the index of the first line of order o + 1. */
let itemStarts: number[] | null = null;
function lineStarts(): number[] {
	if (!itemStarts) {
		itemStarts = [0];
		for (let order = 1; order <= 2500; order++) {
			itemStarts.push(itemStarts[order - 1] + 1 + (order % 3));
		}
	}
	return itemStarts;
}

function orderItems(): SampleTable {
	const starts = lineStarts();
	return {
		name: 'order_items',
		kind: 'table',
		columns: [
			column('order_id', 'int8', { pk: true }),
			column('line', 'int4', { pk: true }),
			column('sku', 'text'),
			column('qty', 'int4', { default: '1' }),
			column('price', 'numeric')
		],
		rows: starts[starts.length - 1],
		row: (i) => {
			let low = 0;
			let high = starts.length - 1;
			while (low < high - 1) {
				const mid = (low + high) >> 1;
				if (starts[mid] <= i) low = mid;
				else high = mid;
			}
			const order = low + 1;
			const line = i - starts[low] + 1;
			const seed = mix(order, line);
			return [
				String(order),
				line,
				pick(SKUS, seed),
				1 + (seed % 4),
				money(4_900 + (seed % 20) * 1_000)
			];
		},
		size_bytes: starts[starts.length - 1] * 90
	};
}

function products(): SampleTable {
	return {
		name: 'products',
		kind: 'table',
		columns: [
			column('id', 'uuid', { pk: true, default: 'gen_random_uuid()' }),
			column('sku', 'text'),
			column('name', 'text'),
			column('attributes', 'jsonb', { default: "'{}'::jsonb" }),
			column('image', 'bytea', { nullable: true }),
			column('active', 'bool', { default: 'true' })
		],
		rows: 120,
		row: (i) => {
			const seed = mix(i, 7);
			const sku = `${pick(SKUS, seed)}-${pad(i + 1, 3)}`;
			const attributes = `{"size": "${pick(SIZES, seed >> 3)}", "tags": ["${i % 4 === 0 ? 'sale' : 'new'}"], "color": "${pick(COLORS, seed >> 5)}"}`;
			const image =
				i % 6 === 5
					? null
					: `\\x89504e470d0a1a0a0000000d49484452${mix(i, 8).toString(16).padStart(8, '0')}${mix(i, 9).toString(16).padStart(8, '0')}`;
			return [
				orderedUuid(i, 11),
				sku,
				`${pick(COLORS, seed >> 5)} ${sku.split('-')[0].toLowerCase()}`,
				attributes,
				image,
				i % 9 !== 4
			];
		},
		size_bytes: 120 * 420
	};
}

/** A wide table with a name that needs quoting, long text and json values. */
function dailyReport(): SampleTable {
	const metrics = Array.from({ length: 30 }, (_, k) => {
		const type: ColumnType = k % 3 === 0 ? 'int4' : k % 3 === 1 ? 'numeric' : 'float8';
		return column(`metric_${pad(k + 1)}`, type, { nullable: k % 7 === 6 });
	});
	const columns = [
		column('id', 'int4', { pk: true }),
		column('day', 'date'),
		column('region', 'text'),
		...metrics,
		column('visitors', 'int8'),
		column('conversion_rate', 'float8'),
		column('commentary', 'text', { nullable: true }),
		column('raw_payload', 'jsonb'),
		column('reviewed_by', 'text', { nullable: true }),
		column('reviewed_at', 'timestamptz', { nullable: true }),
		column('Notes (internal)', 'text', { nullable: true })
	];
	return {
		name: 'Daily Report',
		kind: 'table',
		columns,
		rows: 60,
		row: (i) => {
			const id = i + 1;
			const values: QueryValue[] = [id, pgDate(BASE + i * 24 * HOUR), pick(REGIONS, mix(id, 12))];
			metrics.forEach((metric, k) => {
				const seed = mix(id, 100 + k);
				if (metric.nullable && seed % 5 === 0) values.push(null);
				else if (metric.type === 'int4') values.push(seed % 10_000);
				else if (metric.type === 'numeric') values.push(money(seed % 1_000_000));
				else values.push(Math.round((seed % 100_000) / 7) / 100);
			});
			const long = id % 4 === 1;
			values.push(
				String(5_000 + (mix(id, 13) % 90_000)),
				Math.round((mix(id, 14) % 900) / 9) / 100,
				long ? LOREM.repeat(6).trim() : id % 4 === 2 ? null : LOREM.slice(0, 140).trim(),
				JSON.stringify({
					region: pick(REGIONS, mix(id, 12)),
					hours: Array.from({ length: 24 }, (_, h) => mix(id, 200 + h) % 500)
				})
					.replace(/,"/g, ', "')
					.replace(/":/g, '": '),
				id % 3 === 0 ? null : `${pick(FIRST, id)} ${pick(LAST, id)}`,
				id % 3 === 0 ? null : pgTimestamp(BASE + i * 24 * HOUR + 20 * HOUR),
				id % 5 === 0 ? 'Numbers for this day were re-imported after the outage.' : null
			);
			return values;
		},
		size_bytes: 60 * 4_800
	};
}

function events(): SampleTable {
	return {
		name: 'events',
		kind: 'table',
		columns: [
			column('id', 'int8', { pk: true, default: "nextval('events_id_seq'::regclass)" }),
			column('kind', 'text'),
			column('customer_id', 'int8', { nullable: true }),
			column('payload', 'jsonb'),
			column('occurred_at', 'timestamptz', { default: 'now()' })
		],
		rows: 6_200,
		row: (i) => {
			const id = i + 1;
			const seed = mix(id, 15);
			return [
				String(id),
				pick(EVENT_KINDS, seed),
				seed % 4 === 0 ? null : String((seed % 1200) + 1),
				`{"path": "/p/${pick(SKUS, seed >> 4).toLowerCase()}", "ms": ${seed % 900}}`,
				pgTimestamp(BASE + id * 0.25 * HOUR)
			];
		},
		size_bytes: 6_200 * 140
	};
}

/** A view without a key: customers who ordered (every customer except each fourth). */
function activeCustomers(): SampleTable {
	const base = customers();
	return {
		name: 'active_customers',
		kind: 'view',
		columns: [...base.columns.slice(0, 3), column('last_order_at', 'timestamptz')].map((c) => ({
			...c,
			primary_key: false,
			nullable: true,
			default: null
		})),
		rows: 900,
		row: (i) => {
			const id = i + 1 + Math.floor(i / 3);
			const [key, email, full] = base.row(id - 1);
			return [key ?? null, email ?? null, full ?? null, pgTimestamp(BASE + id * 2.1 * HOUR)];
		},
		size_bytes: null
	};
}

function migrations(names: string[]): SampleTable {
	return {
		name: 'migrations',
		kind: 'table',
		columns: [
			column('name', 'text', { pk: true }),
			column('applied_at', 'timestamptz', { default: 'now()' })
		],
		rows: names.length,
		row: (i) => [names[i], pgTimestamp(BASE + i * 30 * HOUR)],
		size_bytes: 8_192
	};
}

function systemMigrations(): SampleTable {
	return {
		...migrations(['0001_platform', '0002_platform_migrations']),
		name: 'system_migrations'
	};
}

function platform(names: string[]): SampleSchema {
	return { name: '_platform', locked: true, tables: [migrations(names), systemMigrations()] };
}

// ------------------------------------------------------------------ checkout and workspace

function payments(): SampleTable {
	return {
		name: 'payments',
		kind: 'table',
		columns: [
			column('id', 'uuid', { pk: true, default: 'gen_random_uuid()' }),
			column('order_ref', 'text'),
			column('provider', 'text'),
			column('amount', 'numeric'),
			column('currency', 'text', { default: "'IDR'::text" }),
			column('status', 'text'),
			column('created_at', 'timestamptz', { default: 'now()' })
		],
		rows: 300,
		row: (i) => {
			const seed = mix(i, 21);
			return [
				orderedUuid(i, 22),
				`SO-${pad(1000 + i, 5)}`,
				seed % 3 === 0 ? 'xendit' : 'midtrans',
				money(50_000_00 + (seed % 2_000_000_00)),
				'IDR',
				pick(['settled', 'settled', 'settled', 'pending', 'failed'], seed >> 2),
				pgTimestamp(BASE + i * 3 * HOUR)
			];
		},
		size_bytes: 300 * 180
	};
}

function refunds(): SampleTable {
	return {
		name: 'refunds',
		kind: 'table',
		columns: [
			column('id', 'int8', { pk: true, default: "nextval('refunds_id_seq'::regclass)" }),
			column('payment_id', 'uuid'),
			column('amount', 'numeric'),
			column('reason', 'text', { nullable: true }),
			column('created_at', 'timestamptz', { default: 'now()' })
		],
		rows: 12,
		row: (i) => [
			String(i + 1),
			orderedUuid(i * 20, 22),
			money(50_000_00 + (mix(i, 23) % 500_000_00)),
			i % 3 === 0 ? null : 'Item arrived damaged.',
			pgTimestamp(BASE + (i * 20 + 5) * 3 * HOUR)
		],
		size_bytes: 8_192
	};
}

const COUNTRIES: [string, string, string][] = [
	['AU', 'Australia', 'AUD'],
	['BN', 'Brunei', 'BND'],
	['CN', 'China', 'CNY'],
	['DE', 'Germany', 'EUR'],
	['GB', 'United Kingdom', 'GBP'],
	['ID', 'Indonesia', 'IDR'],
	['IN', 'India', 'INR'],
	['JP', 'Japan', 'JPY'],
	['KR', 'South Korea', 'KRW'],
	['MY', 'Malaysia', 'MYR'],
	['NL', 'Netherlands', 'EUR'],
	['PH', 'Philippines', 'PHP'],
	['SG', 'Singapore', 'SGD'],
	['TH', 'Thailand', 'THB'],
	['US', 'United States', 'USD'],
	['VN', 'Vietnam', 'VND']
];
const RATE_CURRENCIES = ['AUD', 'EUR', 'JPY', 'SGD', 'USD'];

function countries(): SampleTable {
	return {
		name: 'countries',
		kind: 'table',
		columns: [
			column('code', 'text', { pk: true }),
			column('name', 'text'),
			column('currency', 'text')
		],
		rows: COUNTRIES.length,
		row: (i) => [...COUNTRIES[i]],
		size_bytes: 8_192
	};
}

function exchangeRates(): SampleTable {
	const days = 30;
	return {
		name: 'exchange_rates',
		kind: 'table',
		columns: [
			column('currency', 'text', { pk: true }),
			column('day', 'date', { pk: true }),
			column('rate', 'numeric')
		],
		rows: RATE_CURRENCIES.length * days,
		row: (i) => {
			const currency = RATE_CURRENCIES[Math.floor(i / days)];
			const day = i % days;
			const base = { AUD: 10_400, EUR: 17_100, JPY: 104, SGD: 12_000, USD: 15_900 }[currency] ?? 1;
			return [
				currency,
				pgDate(BASE + day * 24 * HOUR),
				(base * (1 + ((mix(i, 31) % 200) - 100) / 10_000)).toFixed(4)
			];
		},
		size_bytes: 16_384
	};
}

function usersView(): SampleTable {
	return {
		name: 'users_view',
		kind: 'view',
		columns: [
			column('id', 'uuid', { nullable: true }),
			column('email', 'text', { nullable: true }),
			column('created_at', 'timestamptz', { nullable: true })
		],
		rows: 0,
		row: () => [],
		size_bytes: null
	};
}

// ------------------------------------------------------------------ catalogs

const BUILDERS: Record<SampleCatalogName, () => SampleSchema[]> = {
	storefront: () => [
		{
			name: 'public',
			locked: false,
			tables: [
				activeCustomers(),
				customers(),
				dailyReport(),
				events(),
				orderItems(),
				orders(),
				products()
			]
		},
		platform(['20261002_init', '20261015_orders', '20261103_products', '20261128_daily_report'])
	],
	checkout: () => [
		{ name: 'public', locked: false, tables: [payments(), refunds()] },
		platform(['20261005_init', '20261020_refunds'])
	],
	starter: () => [{ name: 'public', locked: false, tables: [] }, platform([])],
	workspace: () => [
		{ name: 'shared', locked: false, tables: [countries(), exchangeRates()] },
		{ name: 'public', locked: false, tables: [] },
		{ name: 'auth', locked: true, tables: [usersView()] },
		{ name: 'billing', locked: true, tables: [] },
		{ name: 'ledger', locked: true, tables: [] },
		platform([])
	]
};

const cache = new Map<SampleCatalogName, SampleSchema[]>();

/** The schemas of a sample catalog (built once per page load). */
export function catalogFor(name: SampleCatalogName): SampleSchema[] {
	let catalog = cache.get(name);
	if (!catalog) {
		catalog = BUILDERS[name]();
		cache.set(name, catalog);
	}
	return catalog;
}

/** Bytes the sample data takes (for `size_bytes` of a new database). */
export function catalogSize(name: SampleCatalogName): number {
	return catalogFor(name)
		.flatMap((schema) => schema.tables)
		.reduce((sum, table) => sum + (table.size_bytes ?? 0), 0);
}
