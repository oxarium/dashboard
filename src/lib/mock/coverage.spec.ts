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

/**
 * Operations the browser mock deliberately leaves out, as written in the contract. Each needs a
 * reason here: a transport a browser `fetch` cannot serve, or a caller that is never the
 * dashboard (the CLI, a container client, GitHub). A mock route for one of them may answer
 * 409/426, but it never counts as coverage. An operation a screen calls is never listed.
 */
const OUT_OF_SCOPE: readonly string[] = [
	// The CLI's WebSocket byte tunnel (`oxa db tunnel`); the dashboard never opens it.
	'GET /v1/databases/{database_id}/tunnel',
	// Service definitions come from `oxarium.toml` through the CLI; the dashboard shows and
	// changes what an environment runs (`/v1/environments/{id}/services`), not the definition.
	'GET /v1/projects/{project_id}/services',
	'POST /v1/projects/{project_id}/services',
	'GET /v1/services/{service_id}',
	'PATCH /v1/services/{service_id}',
	'DELETE /v1/services/{service_id}',
	// New deployments are made by `oxa deploy` and the GitHub App (they upload source or name an
	// image); the dashboard only redeploys, promotes, rolls back and cancels.
	'POST /v1/environments/{environment_id}/deployments',
	'POST /v1/deployments/{deployment_id}/start',
	// Migrations are planned and applied by the CLI and by deployments; the dashboard has no
	// migrations screen (the applied ones are rows of the `_platform` schema in the table viewer).
	'GET /v1/databases/{database_id}/migrations',
	'POST /v1/databases/{database_id}/migrations',
	'POST /v1/databases/{database_id}/migrations/plan',
	// Called by container clients and by the registry itself.
	'GET /v1/registry/jwks',
	'GET /v1/registry/token',
	'POST /v1/registry/token',
	// Called by GitHub.
	'POST /webhooks/github',
	// A form post that answers an HTML hand-off page, not JSON: the mock serves it from its
	// submit listener (`./index.ts`), where a route handler cannot.
	'POST /v1/admin/github/app/manifest'
];

describe('API mock', () => {
	const operations = contractOperations();
	const covered = operations.filter((operation) => !OUT_OF_SCOPE.includes(operation));

	it('reads the contract', () => {
		expect(operations.length).toBeGreaterThan(40);
	});

	it.each(covered)('implements %s', (operation) => {
		const [method, path] = operation.split(' ') as [string, string];
		expect(handles(method, path.replace(/\{[^}]+\}/g, 'sample-id'))).toBe(true);
	});

	it.each(OUT_OF_SCOPE)('lists %s as out of scope, and it exists in the contract', (operation) => {
		expect(operations).toContain(operation);
	});
});
