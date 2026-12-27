import { expect, it, vi } from 'vitest';

vi.mock('$app/env/public', () => ({ PUBLIC_API_URL: 'https://api.example.com/' }));
const { firstDeployLines } = await import('./first-deploy');

it('installs the newest command line, signs in at this server and deploys the project', () => {
	expect(firstDeployLines('abcdefghijklmnopqrst', 'production')).toEqual({
		install: 'curl -fsSL https://github.com/oxarium/cli/releases/latest/download/install.sh | sh',
		login: 'oxa login --api-url https://api.example.com',
		deploy: 'oxa link abcdefghijklmnopqrst && oxa deploy --env production'
	});
});
