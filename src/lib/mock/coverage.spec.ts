import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { handles } from './handlers';

/** Every operation in the contract, as "METHOD /path" with sample path parameters. */
function contractOperations(): string[] {
	const schema = readFileSync(new URL('../api/schema.d.ts', import.meta.url), 'utf8');
	const block = schema.slice(
		schema.indexOf('export interface paths {'),
		schema.indexOf('export type webhooks')
	);
	const operations: string[] = [];
	let current = '';
	for (const line of block.split('\n')) {
		const path = /^ {4}"(\/[^"]*)": \{$/.exec(line);
		if (path) current = path[1]!;
		const method = /^ {8}(get|put|post|delete|patch): /.exec(line);
		if (current && method) operations.push(`${method[1].toUpperCase()} ${current}`);
	}
	return operations;
}

describe('API mock', () => {
	const operations = contractOperations();

	it('reads the contract', () => {
		expect(operations.length).toBeGreaterThan(40);
	});

	it.each(operations)('implements %s', (operation) => {
		const [method, path] = operation.split(' ') as [string, string];
		expect(handles(method, path.replace(/\{[^}]+\}/g, 'sample-id'))).toBe(true);
	});
});
