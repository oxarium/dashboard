// A stand-in for the instance's DNS-over-HTTPS resolver on the int stack (DNS_RESOLVER_URL), so
// the walk can say what DNS holds for a name: the backend's domain checks (TXT, CNAME, A) and its
// sender domain check (SPF, DMARC) ask here. It answers the JSON form the backend reads
// (backend/src/compute/domains.rs `parse_doh`).
//
//   GET  /dns-query?name=&type=       { Status: 0, Answer: [{ name, type, data }] }, or Status 3
//                                     for a name it was told nothing about
//   PUT  /_int/records/{name}/{TYPE}  body: JSON array of values; replaces that record set
//   POST /_int/fail/{name}            every lookup of that name answers 502 (a resolver that is down)
//   DELETE /_int/records              forget everything
//
// Node 22+, no dependencies. Development only: nothing here is a real resolver.
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT || 8053);
/** @type {Record<string, number>} */
const TYPES = { A: 1, CNAME: 5, TXT: 16, AAAA: 28 };
/** name → type → values
 * @type {Map<string, Map<string, string[]>>} */
const records = new Map();
/** @type {Set<string>} */
const failing = new Set();

/** @param {import('node:http').ServerResponse} res @param {number} status @param {unknown} body */
const reply = (res, status, body) => {
	res.writeHead(status, { 'content-type': 'application/dns-json' });
	res.end(JSON.stringify(body));
};
/** @param {import('node:http').IncomingMessage} req @returns {Promise<string>} */
const read = (req) =>
	new Promise((resolve) => {
		let body = '';
		req.on('data', (/** @type {Buffer} */ chunk) => (body += chunk.toString()));
		req.on('end', () => resolve(body));
	});
/** @param {string} name */
const key = (name) => name.toLowerCase().replace(/\.$/, '');

/** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res */
async function answer(req, res) {
	const url = new URL(req.url ?? '/', 'http://doh');
	const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
	if (req.method === 'GET' && url.pathname === '/dns-query') {
		const name = key(url.searchParams.get('name') ?? '');
		const type = (url.searchParams.get('type') ?? 'A').toUpperCase();
		if (failing.has(name)) return reply(res, 502, { error: 'resolver down' });
		const values = records.get(name)?.get(type);
		if (!records.has(name)) return reply(res, 200, { Status: 3 });
		return reply(res, 200, {
			Status: 0,
			Answer: (values ?? []).map((value) => ({
				name,
				type: TYPES[type] ?? 0,
				TTL: 60,
				data: type === 'TXT' ? `"${value}"` : value
			}))
		});
	}
	if (parts[0] === '_int' && parts[1] === 'records' && req.method === 'PUT' && parts.length === 4) {
		const sent = /** @type {unknown} */ (JSON.parse((await read(req)) || '[]'));
		const values = Array.isArray(sent) ? sent.map(String) : [];
		const name = key(parts[2] ?? '');
		const type = (parts[3] ?? '').toUpperCase();
		/** @type {Map<string, string[]>} */
		const sets = records.get(name) ?? new Map();
		records.set(name, sets.set(type, values));
		return reply(res, 200, { name, type, values });
	}
	if (parts[0] === '_int' && parts[1] === 'fail' && req.method === 'POST' && parts.length === 3) {
		failing.add(key(parts[2] ?? ''));
		return reply(res, 200, { failing: [...failing] });
	}
	if (parts[0] === '_int' && parts[1] === 'records' && req.method === 'DELETE') {
		records.clear();
		failing.clear();
		return reply(res, 200, {});
	}
	reply(res, 404, { error: 'not found' });
}

createServer((req, res) => {
	answer(req, res).catch(() => reply(res, 400, { error: 'bad request' }));
}).listen(PORT, '0.0.0.0');
