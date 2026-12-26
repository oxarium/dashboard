import { describe, expect, it } from 'vitest';
import { ComposeError, entry, pairs, placeholders, readYaml, scalar } from './compose-file';

const FILE = `# a comment
name: "shop"
services:
  web:
    image: nginx:1.29   # the newest
    ports: ["8080:80", '443:443']
    environment:
      - URL=\${PUBLIC_URL}
      - "GREETING=a # b"
    depends_on:
      db: { condition: service_healthy }
  db:
    image: postgres:18
    volumes:
    - data:/var/lib/postgresql
    healthcheck:
      test: |
        pg_isready
        -U app
volumes:
  data:
`;

describe('the reader of compose files', () => {
	it('reads maps, lists, quotes, comments and what stands in one line', () => {
		const root = readYaml(FILE);
		expect(scalar(entry(root, 'name')?.value)).toBe('shop');
		const services = entry(root, 'services')!.value;
		const web = entry(services, 'web')!;
		expect(web.line).toBe(4);
		expect(scalar(entry(web.value, 'image')?.value)).toBe('nginx:1.29');
		expect(pairs(entry(web.value, 'ports')?.value).map((one) => one.key)).toEqual([
			'8080:80',
			'443:443'
		]);
		expect(pairs(entry(web.value, 'environment')?.value)).toEqual([
			{ key: 'URL', value: '${PUBLIC_URL}', line: 8 },
			{ key: 'GREETING', value: 'a # b', line: 9 }
		]);
		expect(pairs(entry(web.value, 'depends_on')?.value).map((one) => one.key)).toEqual(['db']);
		const db = entry(services, 'db')!.value;
		// A list at the depth of its key.
		expect(pairs(entry(db, 'volumes')?.value)[0]?.key).toBe('data:/var/lib/postgresql');
		expect(scalar(entry(entry(db, 'healthcheck')?.value, 'test')?.value)).toBe(
			'pg_isready\n-U app'
		);
		expect(entry(entry(root, 'volumes')?.value, 'data')).toBeTruthy();
	});

	it('follows anchors, and values that go on over the next line', () => {
		const root = readYaml(
			'x: &shared\n  A: 1\n  B: 2\nservices:\n  web:\n    environment: *shared\n    command: one\n      two\n  job:\n    environment:\n      <<: *shared\n      C: 3\n'
		);
		const services = entry(root, 'services')!.value;
		const names = (service: string) =>
			pairs(entry(entry(services, service)!.value, 'environment')?.value).map((one) => one.key);
		expect(names('web')).toEqual(['A', 'B']);
		expect(names('job')).toEqual(['A', 'B', 'C']);
		expect(scalar(entry(entry(services, 'web')!.value, 'command')?.value)).toBe('one two');
	});

	it.each([
		['a tab', 'services:\n\tweb:\n', 2],
		['a line too deep', 'services:\n  web:\n    image: a\n      ports: b\n', 4],
		['a line without a key', 'services:\n  web\n', 2],
		['the same key twice', 'services:\n  web:\n    image: a\n    image: b\n', 4],
		['a quote left open', 'services:\n  web:\n    image: "a\n', 3]
	])('names the line of %s', (_, text, line) => {
		let caught: unknown;
		try {
			readYaml(text);
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(ComposeError);
		expect((caught as ComposeError).line).toBe(line);
	});

	it('finds the names a file asks for', () => {
		expect(
			placeholders('a: ${A}\nb: ${B:-2}\nc: $C and ${A}\nd: $$NOT\n# ${NO}\ne: ${E:?why}')
		).toEqual([
			{ name: 'A', default: null, must: null },
			{ name: 'B', default: '2', must: null },
			{ name: 'C', default: null, must: null },
			{ name: 'E', default: null, must: 'why' }
		]);
	});
});
