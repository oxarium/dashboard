// A repository linked by its address (contract compute.md, "Any other Git"), simulated: the link with
// its key and its webhook, and what a build finds over there. The address decides that:
// - `private` in its path: it opens with a key or a token only;
// - `locked`: with neither of them, as when nobody has added the key yet;
// - `empty`: there is nothing in it that the builder knows;
// - `monorepo`: there are several apps in it, and a person says which ones run;
// - `voting`: the same, and a compose file starts all of them with what they work with. In `stack` it
//   asks for something first, and in `homelab` it wants more than an app gets (./repository-file).
// Off with sessionStorage['oxarium-mock-git'] = '0', as on a server from before, or with why it does
// not build (`Meta.cannot_build`): 'too_small', 'switched_off', …
import type { CannotBuild } from '#lib/api/types.js';
import type { Deployment } from '#lib/features/compute/api.js';
import type { RepositoryLink } from '#lib/features/compute/deploys-api.js';
import { readAddress, type Address } from '#lib/features/git/address.js';
import type { GitAuth, GitLink } from '#lib/features/git/api.js';
import {
	actorOf,
	audit,
	empty,
	fail,
	json,
	now,
	projectById,
	requireRole,
	str,
	validate,
	type Ctx,
	type Handler
} from './context';
import { entry, readYaml, scalar } from './compose-file';
import { uuid, type MockProject } from './db';
import { hosts } from './hosts';

const REASONS: readonly CannotBuild[] = [
	'agent_too_old',
	'too_small',
	'no_sandbox',
	'switched_off',
	'no_server',
	'not_set_up'
];
const wished = () =>
	typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('oxarium-mock-git');
export const cannotBuild = () => REASONS.find((one) => one === wished()) ?? null;
export const gitOn = () => wished() !== '0' && cannotBuild() === null;

/** Their servers' keys come with the release; any other one is learned by the first build. */
const KNOWN = ['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org'];
export const FINGERPRINT = 'SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU';
/** How long a build takes to have the source (ms). */
export const FETCHED_AFTER = 4_000;

const random = (count: number) =>
	btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(count))));
const webhookSecret = () => `oxg_${random(24).replace(/[+/]/g, 'x')}`;
export const publicKey = (name: string) =>
	`ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${random(32).slice(0, 43)} oxarium-${name}`;

const stored = (address: Address, key: boolean) =>
	`${address.ssh || key ? 'ssh://git@' : 'https://'}${address.host}${address.port && `:${address.port}`}/${address.name}`;

/** The same host and path is the same repository, whichever way leads there. */
function again(before: RepositoryLink | undefined, address: Address): RepositoryLink | null {
	const known = before?.git ? readAddress(before.git.url) : '';
	const same = typeof known !== 'string' && known.host === address.host;
	return same && known.name === address.name ? (before ?? null) : null;
}

/** `PUT …/repository` with `provider: git`, and the webhook's secret when this call made it. */
export function linkByAddress(
	ctx: Ctx,
	project: MockProject,
	before: RepositoryLink | undefined
): { link: RepositoryLink; webhook_secret: string | null } {
	const { body } = ctx;
	const address = readAddress(str(body, 'url'));
	if (typeof address === 'string')
		return fail(422, 'validation_failed', [{ field: 'url', code: address }]);
	const auth = (body.auth ?? (address.ssh ? 'key' : 'none')) as GitAuth;
	const branch = str(body, 'production_branch').trim();
	const known = again(before, address);
	validate([
		[
			'auth',
			address.ssh ? auth === 'key' : ['none', 'key', 'token'].includes(auth),
			'invalid_value'
		],
		['url', auth !== 'key' || address.ssh || !address.port, 'ssh_address_required'],
		[
			'token',
			auth !== 'token' || str(body, 'token') !== '' || known?.git?.auth === 'token',
			'required'
		],
		['production_branch', !/[\s~^:?*[\\]|\.\.|^-/.test(branch), 'invalid_format'],
		[
			'previews',
			[undefined, 'off', 'all_branches'].includes(body.previews as string),
			'invalid_value'
		]
	]);
	const ssh = address.ssh || auth === 'key';
	const link: RepositoryLink = {
		provider: 'git',
		installation_id: null,
		repository: address.name,
		production_branch: branch || known?.production_branch || null,
		previews: (body.previews ?? 'off') as RepositoryLink['previews'],
		git: {
			url: stored(address, ssh),
			auth,
			username:
				auth === 'token' ? str(body, 'username').trim() || known?.git?.username || 'git' : null,
			public_key: auth === 'key' ? (known?.git?.public_key ?? publicKey(project.slug)) : null,
			host_key: !ssh
				? null
				: KNOWN.includes(address.host)
					? { type: 'ssh-ed25519', fingerprint: FINGERPRINT, learned: false }
					: (known?.git?.host_key ?? null),
			webhook: known?.git?.webhook ?? {
				url: `${hosts.console}/webhooks/git/${uuid()}`,
				last_at: null,
				last_result: null
			}
		},
		linked_by: actorOf(ctx.principal!),
		linked_at: now()
	};
	return { link, webhook_secret: known ? null : webhookSecret() };
}

const found = (name: string, framework: string, kind: 'web' | 'worker' = 'web') => ({
	name,
	kind,
	root: `apps/${name}`,
	framework,
	build: null
});
const SEVERAL: DeploymentChoice = {
	service_name: 'web',
	apps: [found('docs', 'Astro'), found('mailer', 'go', 'worker'), found('web', 'Next.js')]
};

type DeploymentChoice = NonNullable<Deployment['choice']>;
/** Repositories with a compose file: the apps in them, and the file itself. */
type ComposeFile = {
	file: string;
	compose: string;
	apps: DeploymentChoice['apps'];
	/** What its documents have people run by hand in a service. */
	byHand?: Record<string, string>;
};
const FILES: Record<string, ComposeFile> = {
	voting: {
		file: 'docker-compose.yml',
		apps: [
			{ ...found('result', 'Express'), root: 'result' },
			{ ...found('vote', 'Flask'), root: 'vote' },
			{ ...found('worker', 'dotnet', 'worker'), root: 'worker' }
		],
		compose: `services:
  vote:
    build: ./vote
    depends_on: [redis]
    volumes:
      - ./vote:/usr/local/app
    ports:
      - "8080:80"
  result:
    build: ./result
    depends_on: [db]
    ports:
      - "8081:80"
  worker:
    build: ./worker
    depends_on: [redis, db]
  redis:
    image: redis:alpine
  db:
    image: postgres:15-alpine
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
    volumes:
      - db-data:/var/lib/postgresql/data
  seed:
    build: ./seed-data
    profiles: [seed]
volumes:
  db-data:
`
	},
	stack: {
		file: 'compose.yml',
		apps: [
			{ ...found('backend', 'FastAPI'), root: 'backend' },
			{ ...found('frontend', 'Vite'), root: 'frontend' }
		],
		byHand: { backend: 'bash scripts/prestart.sh' },
		compose: `services:
  db:
    image: postgres:17
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
    volumes:
      - app-db-data:/var/lib/postgresql/data
  backend:
    build: ./backend
    depends_on: [db]
    environment:
      POSTGRES_SERVER: db
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
      SECRET_KEY: \${SECRET_KEY}
      FIRST_SUPERUSER: \${FIRST_SUPERUSER:?The e-mail address of the first account}
      FIRST_SUPERUSER_PASSWORD: \${FIRST_SUPERUSER_PASSWORD:?Its password}
      LOG_LEVEL: \${LOG_LEVEL:-info}
    ports:
      - "8000:8000"
  frontend:
    build: ./frontend
    ports:
      - "5173:80"
volumes:
  app-db-data:
`
	},
	homelab: {
		file: 'docker-compose.yml',
		apps: [],
		compose: `services:
  panel:
    build: .
    ports:
      - "3000:3000"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
`
	}
};
/** The compose file of a repository, where it has one. */
export const composeIn = (link: RepositoryLink) =>
	Object.entries(FILES).find(([word]) => link.repository.includes(word))?.[1];

/** What a build says about it, for whoever chooses. */
export function offered(link: RepositoryLink): DeploymentChoice['compose'] {
	const one = composeIn(link);
	if (!one) return null;
	const services = entry(readYaml(one.compose), 'services')?.value;
	return {
		file: one.file,
		services: (services?.kind === 'map' ? services.entries : []).map(({ key, value }) => ({
			name: key,
			built: entry(value, 'build') !== undefined,
			image: scalar(entry(value, 'image')?.value) || null,
			started: entry(value, 'profiles') === undefined
		}))
	};
}

/**
 * Why the builder cannot have the source, or cannot do anything with it. `chosen`: somebody said
 * which of its apps run.
 */
function refused(link: RepositoryLink, git: GitLink, chosen: boolean): Partial<Deployment> | null {
	const name = link.repository;
	const host = new URL(git.url.replace(/^ssh/, 'https')).host;
	if (name.includes('locked') || (name.includes('private') && git.auth === 'none'))
		return {
			status_message: 'source_fetch_failed',
			status_detail:
				git.auth === 'key'
					? `git@${host}: Permission denied (publickey).`
					: `fatal: could not read Username for 'https://${host}': terminal prompts disabled`
		};
	if (name.includes('monorepo') && !chosen)
		return {
			status_message: 'detection_failed',
			status_detail:
				'service web: apps/docs, apps/mailer and apps/web each hold an app: name them in oxarium.toml, or set the root of this one',
			choice: SEVERAL
		};
	const compose = chosen ? null : offered(link);
	if (compose)
		return {
			status_message: 'detection_failed',
			status_detail: `${compose.file} lists what this repository runs`,
			choice: { service_name: 'web', apps: composeIn(link)?.apps ?? [], compose }
		};
	return name.includes('empty')
		? {
				status_message: 'detection_failed',
				status_detail: 'No package.json, Dockerfile, go.mod or index.html in the repository'
			}
		: null;
}

/**
 * The builder looked at the repository: the deployment and the link say what it found. False when
 * the build ends there.
 */
export function fetched(link: RepositoryLink, item: Deployment, chosen: boolean): boolean {
	const { git } = link;
	if (!git) return true;
	const failure = refused(link, git, chosen);
	if (failure?.status_message !== 'source_fetch_failed') {
		link.production_branch ??= 'main';
		if (git.auth === 'key')
			git.host_key ??= { type: 'ssh-ed25519', fingerprint: FINGERPRINT, learned: true };
		item.git = {
			repository: link.repository,
			sha: item.git?.sha ?? uuid().replace(/-/g, '') + uuid().slice(0, 8),
			branch: item.git?.branch ?? link.production_branch,
			message: 'Start with the first page',
			author: 'Rani Wijaya',
			pull_request: null
		};
	}
	if (!failure) return true;
	Object.assign(item, failure, { status: 'failed', finished_at: now() });
	for (const entry of item.builds) entry.state = 'skipped';
	return false;
}

function linked(ctx: Ctx): { project: MockProject; link: RepositoryLink; git: GitLink } {
	const project = projectById(ctx, ctx.params.project ?? '');
	requireRole(ctx, project.workspace_id, 'admin');
	const link = ctx.db.compute?.[project.id]?.repository;
	return link?.git ? { project, link, git: link.git } : fail(404, 'not_found');
}

function noted(ctx: Ctx, action: string): GitLink {
	const { project, link, git } = linked(ctx);
	const resource = { type: 'repository', id: null, name: link.repository };
	audit(ctx, project.workspace_id, action, resource, { project_id: project.id });
	return git;
}

export const gitRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'POST',
		'/v1/projects/:project/repository/webhook-secret',
		(ctx) => {
			const git = noted(ctx, 'repository.webhook_secret_made');
			return json(201, { url: git.webhook.url, secret: webhookSecret() });
		}
	],
	[
		'DELETE',
		'/v1/projects/:project/repository/host-key',
		(ctx) => {
			const git = noted(ctx, 'repository.host_key_forgotten');
			if (git.host_key?.learned) git.host_key = null;
			return empty();
		}
	]
];
