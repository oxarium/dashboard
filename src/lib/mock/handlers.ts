// Request handlers implementing the contract (contract/openapi.yaml) against MockDb.
// Development only. Behaviour mirrors the contract closely enough to build and test the UI:
// roles, CSRF-free cookie session, bearer tokens, approvals (202) for token changes on production,
// the two-step verification requirement, the fleet (`/v1/admin/*`, simulated in ./fleet) and
// managed databases (./database-routes, simulated in ./databases).
import type { Actor, ContainerSpec, Pool, Role, TokenScope } from '#lib/api/types.js';
import { POOLS, TOKEN_SCOPES } from '#lib/api/types.js';
import {
	DAY,
	EMAIL,
	Problem,
	accountView,
	actorOf,
	approvalView,
	approvalWhole,
	audit,
	changeReason,
	empty,
	environmentById,
	fail,
	isOperator,
	json,
	memberWorkspaces,
	mfaRequired,
	nameRules,
	now,
	ownersOf,
	paginate,
	problemResponse,
	projectById,
	requireAccount,
	requireOperator,
	requireRole,
	requireScope,
	roleIn,
	startSession,
	str,
	tokenView,
	uniqueSlug,
	validate,
	workspaceById,
	workspaceView,
	type Ctx,
	type Handler,
	type Principal
} from './context';
import {
	randomToken,
	uuid,
	type MockAccount,
	type MockApproval,
	type MockDb,
	type MockToken
} from './db';
import {
	createJoinToken,
	instanceView,
	newWorkload,
	nodeHealth,
	nodeView,
	overviewView,
	tick,
	visibleInstances,
	workloadView
} from './fleet';
import { randomSecret, verifyTotp } from './totp';
import { applyDatabaseApproval, databaseRoutes } from './database-routes';
import { backedUp, databaseInstanceViews, dropDatabases, tickDatabases } from './databases';
import {
	computeRoutes,
	dropCompute,
	dropEnvironmentCompute,
	markConfigStale,
	tickCompute
} from './compute';
import { PILLAR_FEATURES, dropPillars, pillarRoutes, workspaceNumbers } from './pillars';
import { summaryRoutes } from './summary';
import { billingRoutes } from './billing';
import { ledgerRoutes } from './ledger';
import {
	awaitPayment,
	cloudRoutes,
	hasPaid,
	isCloud,
	reissueCheckout,
	reviewProofs,
	sweepUnpaid
} from './cloud';
import { offeredPlans, platformRoutes, startPlan } from './platform';
import { webhookRoutes } from './webhooks';
import { applyDataApiApproval, dataApiRoutes } from './data-api';
import { alertRoutes, firingAlerts } from './alerts';
import { addonRoutes, addToPreview, dropAddons, tickAddons } from './addons';
import { addonsOn, appRoutes, appsOn, tickApps } from './apps';
import { tickFiles } from './repository-file';
import { importRoutes } from './imports';
import { instanceRoutes } from './instance';
import { releaseRoutes } from './release';
import { adminConsoleRoutes } from './admin';
import { leavingRoutes } from './leaving';
import { analyticsV2Embedded, analyticsV2On, analyticsV2Routes } from './analytics-v2';
import { cannotBuild, gitOn, gitRoutes } from './git';
import { sandboxesOn, sandboxMeta, sandboxRoutes, tickSandboxes } from './sandboxes';
import { isPublicKey } from '#lib/features/variables/api.js';
import { INSTALLED_FEATURES, installedRefusal } from './installed';

// ------------------------------------------------------------------ routes

const routes: [method: string, pattern: string, handler: Handler][] = [
	['GET', '/healthz', () => new Response('ok', { headers: { 'content-type': 'text/plain' } })],
	['GET', '/readyz', () => new Response('ready', { headers: { 'content-type': 'text/plain' } })],

	[
		'GET',
		'/v1/meta',
		({ db }) =>
			json(200, {
				version: '0.1.0-mock',
				setup_required: db.accounts.length === 0,
				edition: isCloud(db) || db.hosted ? 'cloud' : 'self_host',
				sign_in_methods: isCloud(db)
					? ['password', 'github', 'google', 'email_link']
					: ['password'],
				...(db.installed ? {} : { cannot_build: cannotBuild(), ...sandboxMeta(db) }),
				features: db.installed
					? INSTALLED_FEATURES.filter((feature) => feature !== 'logs' || backedUp(db))
					: [
							'projects',
							'environments',
							'variables',
							'members',
							'tokens',
							'approvals',
							'audit',
							'mfa',
							'fleet',
							// Iteration 3; off with sessionStorage['oxarium-mock-databases'] = '0'.
							...(typeof sessionStorage !== 'undefined' &&
							sessionStorage.getItem('oxarium-mock-databases') === '0'
								? []
								: ['databases']),
							// A server from before OB-02 has none: sessionStorage['oxarium-mock-alerts'] = '0'.
							...(typeof sessionStorage !== 'undefined' &&
							sessionStorage.getItem('oxarium-mock-alerts') === '0'
								? []
								: ['alerts']),
							// Drafted or not in the contract yet (./compute, ./pillars); off with
							// sessionStorage['oxarium-mock-pillars'] = '0' to see what a real server shows today.
							...(typeof sessionStorage !== 'undefined' &&
							sessionStorage.getItem('oxarium-mock-pillars') === '0'
								? []
								: ([
										'compute',
										'deploys',
										'registries',
										...(cannotBuild() ? [] : (['builds'] as const)),
										'domains',
										'logs',
										'github',
										'ledger',
										'platform_billing',
										// A server without oxa-analytics: sessionStorage['oxarium-mock-analytics'] = '0'.
										...PILLAR_FEATURES.filter(
											(feature) =>
												feature !== 'analytics' ||
												typeof sessionStorage === 'undefined' ||
												sessionStorage.getItem('oxarium-mock-analytics') !== '0'
										),
										// The workspace's people: a call no server answers yet; off with
										// sessionStorage['oxarium-mock-people'] = '0'.
										...(typeof sessionStorage !== 'undefined' &&
										sessionStorage.getItem('oxarium-mock-people') === '0'
											? []
											: (['people'] as const)),
										// Calls no released server answers yet (types.ts).
										...([
											'instance_backups',
											'instance_release',
											'auth_accounts',
											'auth_custom_domain'
										] as const),
										// The app store (./apps).
										...(appsOn() ? (['apps'] as const) : []),
										// Redis, MySQL and others added to a project (./addons).
										...(addonsOn() ? (['addons'] as const) : []),
										// Any repository by its address (./git).
										...(gitOn() ? (['git'] as const) : []),
										// Containers for code that nobody has read yet (./sandboxes).
										...(sandboxesOn(db) ? (['sandboxes'] as const) : []),
										// oxa-analytics (insights.md "Web analytics v2"); off with
										// sessionStorage['oxarium-mock-analytics-v2'] = '0', the self-hosted
										// default (overview and realtime only) with 'embedded'.
										...(analyticsV2On() ? (['analytics_v2'] as const) : []),
										...(analyticsV2Embedded() ? (['analytics_v2_embedded'] as const) : [])
									] as const))
						]
			})
	],

	// ---------------------------------------------------------------- auth
	[
		'POST',
		'/v1/auth/setup',
		(ctx) => {
			const { db, body } = ctx;
			if (db.accounts.length > 0) fail(409, 'already_set_up');
			if (str(body, 'setup_token') !== db.setup_token) fail(403, 'setup_token_invalid');
			const email = str(body, 'email').trim().toLowerCase();
			const name = str(body, 'name');
			const password = str(body, 'password');
			const workspaceName = str(body, 'workspace_name');
			validate([
				['email', EMAIL.test(email), 'invalid_format'],
				...nameRules('name', name, 80),
				['password', password.length >= 10, 'too_short'],
				...nameRules('workspace_name', workspaceName, 64)
			]);
			const account: MockAccount = {
				id: uuid(),
				email,
				name: name.trim(),
				password,
				created_at: now(),
				mfa_enabled: false,
				totp_secret: null,
				totp_pending: null,
				recovery_codes: []
			};
			const ws = {
				id: uuid(),
				name: workspaceName.trim(),
				slug: uniqueSlug([], workspaceName),
				created_at: now()
			};
			db.accounts.push(account);
			db.workspaces.push(ws);
			db.memberships.push({
				workspace_id: ws.id,
				account_id: account.id,
				role: 'owner',
				joined_at: now()
			});
			// The first account runs the installation: it is an instance operator.
			db.operators.push({ account_id: account.id, granted_at: now() });
			startSession(ctx, account);
			ctx.principal = { kind: 'account', account, sessionId: db.current_session! };
			audit(ctx, ws.id, 'workspace.created', { type: 'workspace', id: ws.id, name: ws.name });
			return json(201, {
				account: accountView(ctx.db, account),
				workspace: workspaceView(ctx, ws.id)
			});
		}
	],
	[
		'POST',
		'/v1/auth/login',
		(ctx) => {
			const { db, body } = ctx;
			const email = str(body, 'email').trim().toLowerCase();
			const password = str(body, 'password');
			validate([
				['email', email.length > 0, 'required'],
				['password', password.length > 0, 'required']
			]);
			const recent = (db.failed_logins[email] ?? []).filter((t) => Date.now() - t < 60_000);
			if (recent.length >= 5) fail(429, 'rate_limited');
			const account = db.accounts.find((a) => a.email === email);
			if (!account || account.password !== password) {
				db.failed_logins[email] = [...recent, Date.now()];
				fail(401, 'invalid_credentials');
			}
			db.failed_logins[email] = [];
			if (account!.mfa_enabled) {
				const ticket = randomToken(32);
				db.mfa_tickets.push({
					ticket,
					account_id: account!.id,
					expires_at: Date.now() + 5 * 60_000
				});
				return json(200, { status: 'mfa_required', mfa_ticket: ticket });
			}
			startSession(ctx, account!);
			return json(200, { status: 'ok', account: accountView(ctx.db, account!) });
		}
	],
	[
		'POST',
		'/v1/auth/login/mfa',
		async (ctx) => {
			const { db, body } = ctx;
			const ticket = str(body, 'mfa_ticket');
			const code = str(body, 'code').trim();
			const entry = db.mfa_tickets.find((t) => t.ticket === ticket);
			if (!entry || entry.expires_at < Date.now()) fail(401, 'session_expired');
			const account = db.accounts.find((a) => a.id === entry!.account_id)!;
			const ok =
				(account.totp_secret && (await verifyTotp(account.totp_secret, code))) ||
				account.recovery_codes.includes(code.toLowerCase());
			if (!ok) fail(401, 'mfa_invalid');
			account.recovery_codes = account.recovery_codes.filter((c) => c !== code.toLowerCase());
			db.mfa_tickets = db.mfa_tickets.filter((t) => t !== entry);
			startSession(ctx, account);
			return json(200, { status: 'ok', account: accountView(ctx.db, account) });
		}
	],
	// README "Recent sign-in": a code (with two-step verification on) or the password confirms
	// this session for 10 minutes. Failures count like those of the sign-in.
	[
		'POST',
		'/v1/auth/confirm',
		async (ctx) => {
			const { db, body, principal } = ctx;
			if (principal?.kind !== 'account') return fail(401, 'unauthenticated');
			const account = principal.account;
			const key = `confirm:${account.email}`;
			const recent = (db.failed_logins[key] ?? []).filter((t) => Date.now() - t < 60_000);
			if (recent.length >= 5) fail(429, 'rate_limited');
			const code = str(body, 'code').trim();
			const password = str(body, 'password');
			let ok: boolean;
			if (account.mfa_enabled) {
				// The password alone is refused once two-step verification is on.
				validate([['code', code.length > 0, 'required']]);
				ok = Boolean(
					(account.totp_secret && (await verifyTotp(account.totp_secret, code))) ||
					account.recovery_codes.includes(code.toLowerCase())
				);
				if (ok)
					account.recovery_codes = account.recovery_codes.filter((c) => c !== code.toLowerCase());
			} else {
				validate([['password', password.length > 0, 'required']]);
				ok = password === account.password;
			}
			if (!ok) {
				db.failed_logins[key] = [...recent, Date.now()];
				fail(401, account.mfa_enabled ? 'mfa_invalid' : 'invalid_credentials');
			}
			db.failed_logins[key] = [];
			const session = db.sessions.find((x) => x.id === principal.sessionId);
			if (session) session.confirmed_at = now();
			return empty();
		}
	],
	[
		'GET',
		'/v1/auth/token',
		(ctx) => {
			// Bearer only (CLI, MCP): a cookie session gets 404.
			const p = ctx.principal;
			if (!p) return fail(401, 'unauthenticated');
			if (p.kind !== 'token') return fail(404, 'not_found');
			return json(200, {
				token: tokenView(p.token),
				workspace: workspaceView(ctx, p.token.workspace_id)
			});
		}
	],
	[
		'POST',
		'/v1/auth/logout',
		({ db }) => {
			db.sessions = db.sessions.filter((s) => s.id !== db.current_session);
			db.current_session = null;
			return empty();
		}
	],

	// ---------------------------------------------------------------- invitations (public)
	[
		'GET',
		'/v1/invitations/:token',
		({ db, params }) => {
			const inv = db.invitations.find((i) => i.token === params.token);
			if (!inv || Date.parse(inv.expires_at) < Date.now()) fail(404, 'not_found');
			const ws = db.workspaces.find((w) => w.id === inv!.workspace_id)!;
			return json(200, {
				workspace_name: ws.name,
				email: inv!.email,
				role: inv!.role,
				expires_at: inv!.expires_at,
				account_exists: db.accounts.some((a) => a.email === inv!.email)
			});
		}
	],
	[
		'POST',
		'/v1/invitations/:token/accept',
		(ctx) => {
			const { db, params, body } = ctx;
			const inv = db.invitations.find((i) => i.token === params.token);
			if (!inv || Date.parse(inv.expires_at) < Date.now()) fail(404, 'not_found');
			const signedIn = ctx.principal?.kind === 'account' ? ctx.principal.account : null;
			let account = db.accounts.find((a) => a.email === inv!.email);
			if (account) {
				if (signedIn?.id !== account.id) fail(409, 'sign_in_required');
			} else {
				const name = str(body, 'name');
				const password = str(body, 'password');
				validate([
					...nameRules('name', name, 80),
					['password', password.length >= 10, 'too_short']
				]);
				account = {
					id: uuid(),
					email: inv!.email,
					name: name.trim(),
					password,
					created_at: now(),
					mfa_enabled: false,
					totp_secret: null,
					totp_pending: null,
					recovery_codes: []
				};
				db.accounts.push(account);
				startSession(ctx, account);
			}
			ctx.principal = { kind: 'account', account: account, sessionId: db.current_session! };
			if (
				!db.memberships.some(
					(m) => m.workspace_id === inv!.workspace_id && m.account_id === account.id
				)
			) {
				db.memberships.push({
					workspace_id: inv!.workspace_id,
					account_id: account.id,
					role: inv!.role,
					joined_at: now()
				});
			}
			db.invitations = db.invitations.filter((i) => i !== inv);
			audit(ctx, inv!.workspace_id, 'member.joined', {
				type: 'account',
				id: account.id,
				name: account.name
			});
			return json(200, workspaceView(ctx, inv!.workspace_id));
		}
	],

	// ---------------------------------------------------------------- me
	[
		'GET',
		'/v1/me',
		(ctx) => {
			const account = requireAccount(ctx);
			return json(200, {
				account: accountView(ctx.db, account),
				workspaces: memberWorkspaces(ctx, account.id)
			});
		}
	],
	[
		'PATCH',
		'/v1/me',
		(ctx) => {
			const account = requireAccount(ctx);
			const name = str(ctx.body, 'name');
			validate(nameRules('name', name, 80));
			account.name = name.trim();
			return json(200, accountView(ctx.db, account));
		}
	],
	[
		'POST',
		'/v1/me/password',
		(ctx) => {
			const account = requireAccount(ctx);
			if (str(ctx.body, 'current_password') !== account.password) fail(401, 'invalid_credentials');
			const next = str(ctx.body, 'new_password');
			validate([['new_password', next.length >= 10, 'too_short']]);
			account.password = next;
			ctx.db.sessions = ctx.db.sessions.filter(
				(s) => s.account_id !== account.id || s.id === ctx.db.current_session
			);
			return empty();
		}
	],
	[
		'POST',
		'/v1/me/mfa/totp',
		(ctx) => {
			const account = requireAccount(ctx);
			if (account.mfa_enabled) fail(409, 'conflict');
			account.totp_pending = randomSecret();
			const label = encodeURIComponent(`Oxarium:${account.email}`);
			return json(200, {
				secret: account.totp_pending,
				otpauth_uri: `otpauth://totp/${label}?secret=${account.totp_pending}&issuer=Oxarium&algorithm=SHA1&digits=6&period=30`
			});
		}
	],
	[
		'POST',
		'/v1/me/mfa/totp/enable',
		async (ctx) => {
			const account = requireAccount(ctx);
			if (account.mfa_enabled || !account.totp_pending) fail(409, 'conflict');
			if (!(await verifyTotp(account.totp_pending!, str(ctx.body, 'code'))))
				fail(401, 'mfa_invalid');
			account.totp_secret = account.totp_pending;
			account.totp_pending = null;
			account.mfa_enabled = true;
			account.recovery_codes = Array.from({ length: 10 }, () => {
				const raw = randomToken(8)
					.replace(/[^a-z0-9]/g, '')
					.padEnd(10, '0');
				return `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
			});
			return json(200, { recovery_codes: account.recovery_codes });
		}
	],
	[
		'POST',
		'/v1/me/mfa/totp/disable',
		async (ctx) => {
			const account = requireAccount(ctx);
			if (str(ctx.body, 'password') !== account.password) fail(401, 'invalid_credentials');
			const code = str(ctx.body, 'code').trim();
			const ok =
				(account.totp_secret && (await verifyTotp(account.totp_secret, code))) ||
				account.recovery_codes.includes(code.toLowerCase());
			if (!ok) fail(401, 'mfa_invalid');
			account.mfa_enabled = false;
			account.totp_secret = null;
			account.recovery_codes = [];
			return empty();
		}
	],
	[
		'GET',
		'/v1/me/sessions',
		(ctx) => {
			const account = requireAccount(ctx);
			const data = ctx.db.sessions
				.filter((s) => s.account_id === account.id)
				.map(({ account_id: _a, ...s }) => ({ ...s, current: s.id === ctx.db.current_session }))
				.sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
			return json(200, { data });
		}
	],
	[
		'DELETE',
		'/v1/me/sessions/:id',
		(ctx) => {
			const account = requireAccount(ctx);
			const session = ctx.db.sessions.find(
				(s) => s.id === ctx.params.id && s.account_id === account.id
			);
			if (!session) fail(404, 'not_found');
			ctx.db.sessions = ctx.db.sessions.filter((s) => s !== session);
			if (ctx.db.current_session === session!.id) ctx.db.current_session = null;
			return empty();
		}
	],

	// ---------------------------------------------------------------- workspaces
	[
		'GET',
		'/v1/workspaces',
		(ctx) => {
			const p = ctx.principal;
			if (!p) fail(401, 'unauthenticated');
			sweepUnpaid(ctx.db);
			const data =
				p!.kind === 'token'
					? [workspaceView(ctx, p!.token.workspace_id)]
					: memberWorkspaces(ctx, p!.account.id);
			return json(200, { data });
		}
	],
	[
		'POST',
		'/v1/workspaces',
		(ctx) => {
			const account = requireAccount(ctx);
			const name = str(ctx.body, 'name');
			// With platform billing on (the cloud), a workspace starts on a chosen plan.
			const plan = isCloud(ctx.db) ? str(ctx.body, 'plan') : '';
			const chosen = offeredPlans(ctx.db).find((p) => p.plan === plan);
			// Its currency (platform-billing.md "Currencies"): as asked, else by the caller's
			// language: IDR for Indonesian, USD otherwise.
			const language = ctx.req.headers.get('Accept-Language') ?? '';
			const currency =
				str(ctx.body, 'currency') || (/^id\b|^[a-z]+-ID\b/i.test(language) ? 'IDR' : 'USD');
			validate([
				...nameRules('name', name, 64),
				...(isCloud(ctx.db)
					? ([
							['plan', plan.length > 0, 'required'],
							['plan', plan.length === 0 || chosen !== undefined, 'invalid'],
							['currency', currency === 'IDR' || currency === 'USD', 'unknown']
						] as [string, boolean, string][])
					: [])
			]);
			if (plan === 'enterprise') fail(403, 'forbidden');
			const ws = {
				id: uuid(),
				name: name.trim(),
				slug: uniqueSlug(
					ctx.db.workspaces.map((w) => w.slug),
					name
				),
				created_at: now(),
				...(isCloud(ctx.db) ? { currency: currency as 'IDR' | 'USD' } : {})
			};
			ctx.db.workspaces.push(ws);
			ctx.db.memberships.push({
				workspace_id: ws.id,
				account_id: account.id,
				role: 'owner',
				joined_at: now()
			});
			audit(ctx, ws.id, 'workspace.created', { type: 'workspace', id: ws.id, name: ws.name });
			// Free starts at once; a paid plan is paid first (platform-billing.md "Prepaid plans").
			if (chosen && chosen.prices[ws.currency ?? 'IDR'] > 0) {
				const checkout = awaitPayment(ctx.db, ws.id, chosen.plan);
				return json(201, { ...workspaceView(ctx, ws.id), checkout });
			}
			if (chosen) startPlan(ctx.db, ws.id, chosen.plan);
			return json(201, workspaceView(ctx, ws.id));
		}
	],
	[
		'GET',
		'/v1/workspaces/:ws',
		(ctx) => json(200, workspaceView(ctx, workspaceById(ctx, ctx.params.ws).id))
	],
	[
		'PATCH',
		'/v1/workspaces/:ws',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'owner');
			const resource = { type: 'workspace', id: ws.id, name: ws.name };
			if ('currency' in ctx.body) {
				// Until the first platform payment is paid (platform-billing.md "Currencies").
				const currency = str(ctx.body, 'currency');
				if (!isCloud(ctx.db)) fail(422, 'not_supported');
				validate([['currency', currency === 'IDR' || currency === 'USD', 'unknown']]);
				if (hasPaid(ctx.db, ws.id)) fail(409, 'conflict');
				if (ws.currency !== currency) {
					ws.currency = currency as 'IDR' | 'USD';
					// Open checkouts in the old currency end; what is due is asked for again.
					reissueCheckout(ctx.db, ws.id);
					if (ctx.db.cloud!.upgrades) delete ctx.db.cloud!.upgrades[ws.id];
					audit(ctx, ws.id, 'workspace.currency_changed', resource, { metadata: { currency } });
				}
			}
			if ('name' in ctx.body) {
				const name = str(ctx.body, 'name');
				validate(nameRules('name', name, 64));
				// Renaming keeps the slug, so links keep working.
				ws.name = name.trim();
				audit(ctx, ws.id, 'workspace.renamed', { ...resource, name: ws.name });
			}
			return json(200, workspaceView(ctx, ws.id));
		}
	],
	[
		'GET',
		'/v1/workspaces/:ws/summary',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			const { db } = ctx;
			const { by_project, ...numbers } = workspaceNumbers(
				db,
				ws.id,
				ctx.url.searchParams.get('range') === '7d' ? 7 : 30
			);
			return json(200, {
				projects: db.projects.filter((p) => p.workspace_id === ws.id).length,
				members: db.memberships.filter((m) => m.workspace_id === ws.id).length,
				pending_approvals: db.approvals.filter(
					(a) => a.workspace_id === ws.id && approvalView(a).status === 'pending'
				).length,
				active_tokens: db.tokens.filter(
					(t) =>
						t.workspace_id === ws.id && (!t.expires_at || Date.parse(t.expires_at) > Date.now())
				).length,
				firing_alerts: firingAlerts(db, ws.id),
				...(isCloud(db) || ws.status === 'pending_deletion'
					? { status: ws.status ?? (db.cloud?.unpaid[ws.id] ? 'pending_payment' : 'active') }
					: {}),
				purge_at: ws.purge_at ?? null,
				...numbers,
				// Per-project alert counts are not modelled: the workspace's count stands above.
				by_project: by_project.map((line) => ({ ...line, firing_alerts: 0 }))
			});
		}
	],

	// ---------------------------------------------------------------- members & invitations
	[
		'GET',
		'/v1/workspaces/:ws/members',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireScope(ctx, 'members:read');
			const data = ctx.db.memberships
				.filter((m) => m.workspace_id === ws.id)
				.map((m) => {
					const a = ctx.db.accounts.find((x) => x.id === m.account_id)!;
					return {
						account_id: a.id,
						email: a.email,
						name: a.name,
						role: m.role,
						joined_at: m.joined_at
					};
				})
				.sort((a, b) => a.joined_at.localeCompare(b.joined_at));
			return json(200, { data });
		}
	],
	[
		'PATCH',
		'/v1/workspaces/:ws/members/:account',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			const callerRole = requireRole(ctx, ws.id, 'admin');
			const membership = ctx.db.memberships.find(
				(m) => m.workspace_id === ws.id && m.account_id === ctx.params.account
			);
			if (!membership) fail(404, 'not_found');
			const role = str(ctx.body, 'role') as Role;
			validate([
				['role', ['owner', 'admin', 'developer', 'viewer'].includes(role), 'invalid_format']
			]);
			const touchesOwner = role === 'owner' || membership!.role === 'owner';
			if (touchesOwner && callerRole !== 'owner') fail(403, 'forbidden');
			if (membership!.role === 'owner' && role !== 'owner' && ownersOf(ctx.db, ws.id) === 1)
				fail(409, 'last_owner');
			const from = membership!.role;
			membership!.role = role;
			const a = ctx.db.accounts.find((x) => x.id === membership!.account_id)!;
			audit(
				ctx,
				ws.id,
				'member.role_changed',
				{ type: 'account', id: a.id, name: a.name },
				{ metadata: { from, to: role } }
			);
			return json(200, {
				account_id: a.id,
				email: a.email,
				name: a.name,
				role,
				joined_at: membership!.joined_at
			});
		}
	],
	[
		'DELETE',
		'/v1/workspaces/:ws/members/:account',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			const self =
				ctx.principal?.kind === 'account' && ctx.principal.account.id === ctx.params.account;
			const callerRole = self ? roleIn(ctx, ws.id) : requireRole(ctx, ws.id, 'admin');
			const membership = ctx.db.memberships.find(
				(m) => m.workspace_id === ws.id && m.account_id === ctx.params.account
			);
			if (!membership) fail(404, 'not_found');
			if (membership!.role === 'owner' && !self && callerRole !== 'owner') fail(403, 'forbidden');
			if (membership!.role === 'owner' && ownersOf(ctx.db, ws.id) === 1) fail(409, 'last_owner');
			ctx.db.memberships = ctx.db.memberships.filter((m) => m !== membership);
			ctx.db.tokens = ctx.db.tokens.filter(
				(t) => !(t.workspace_id === ws.id && t.creator_id === membership!.account_id)
			);
			const a = ctx.db.accounts.find((x) => x.id === membership!.account_id)!;
			audit(ctx, ws.id, 'member.removed', { type: 'account', id: a.id, name: a.name });
			return empty();
		}
	],
	[
		'GET',
		'/v1/workspaces/:ws/invitations',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'admin');
			const data = ctx.db.invitations
				.filter((i) => i.workspace_id === ws.id && Date.parse(i.expires_at) > Date.now())
				.map(({ token: _t, workspace_id: _w, ...rest }) => rest);
			return json(200, { data });
		}
	],
	[
		'POST',
		'/v1/workspaces/:ws/invitations',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			const callerRole = requireRole(ctx, ws.id, 'admin');
			const email = str(ctx.body, 'email').trim().toLowerCase();
			const role = str(ctx.body, 'role') as Role;
			validate([
				['email', EMAIL.test(email), 'invalid_format'],
				['role', ['owner', 'admin', 'developer', 'viewer'].includes(role), 'invalid_format']
			]);
			if (role === 'owner' && callerRole !== 'owner') fail(403, 'forbidden');
			const existing = ctx.db.accounts.find((a) => a.email === email);
			if (
				existing &&
				ctx.db.memberships.some((m) => m.workspace_id === ws.id && m.account_id === existing.id)
			) {
				fail(409, 'conflict');
			}
			ctx.db.invitations = ctx.db.invitations.filter(
				(i) => !(i.workspace_id === ws.id && i.email === email)
			);
			const token = randomToken(32);
			const invitation = {
				id: uuid(),
				workspace_id: ws.id,
				email,
				role,
				token,
				invited_by: actorOf(ctx.principal!),
				expires_at: new Date(Date.now() + 7 * DAY).toISOString(),
				created_at: now()
			};
			ctx.db.invitations.push(invitation);
			audit(
				ctx,
				ws.id,
				'member.invited',
				{ type: 'invitation', id: invitation.id, name: email },
				{ metadata: { role } }
			);
			const { token: _t, workspace_id: _w, ...view } = invitation;
			return json(201, { ...view, accept_url: `${location.origin}/invite/${token}` });
		}
	],
	[
		'DELETE',
		'/v1/workspaces/:ws/invitations/:id',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'admin');
			const inv = ctx.db.invitations.find(
				(i) => i.id === ctx.params.id && i.workspace_id === ws.id
			);
			if (!inv) fail(404, 'not_found');
			ctx.db.invitations = ctx.db.invitations.filter((i) => i !== inv);
			return empty();
		}
	],

	// ---------------------------------------------------------------- projects
	[
		'GET',
		'/v1/workspaces/:ws/projects',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireScope(ctx, 'projects:read');
			const p = ctx.principal;
			const items = ctx.db.projects
				.filter((x) => x.workspace_id === ws.id)
				.filter((x) => p?.kind !== 'token' || !p.token.project_id || p.token.project_id === x.id)
				.sort((a, b) => a.name.localeCompare(b.name));
			return json(200, paginate(ctx, items));
		}
	],
	[
		'POST',
		'/v1/workspaces/:ws/projects',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'developer');
			requireScope(ctx, 'projects:write');
			const name = str(ctx.body, 'name');
			validate(nameRules('name', name, 64));
			const siblings = ctx.db.projects.filter((p) => p.workspace_id === ws.id);
			if (siblings.some((p) => p.name.toLowerCase() === name.trim().toLowerCase()))
				fail(409, 'name_taken');
			const project = {
				id: uuid(),
				workspace_id: ws.id,
				name: name.trim(),
				slug: uniqueSlug(
					siblings.map((p) => p.slug),
					name
				),
				created_at: now(),
				updated_at: now()
			};
			ctx.db.projects.push(project);
			ctx.db.environments.push({
				id: uuid(),
				project_id: project.id,
				name: 'production',
				kind: 'production',
				created_at: now()
			});
			audit(
				ctx,
				ws.id,
				'project.created',
				{ type: 'project', id: project.id, name: project.name },
				{ project_id: project.id }
			);
			return json(201, project);
		}
	],
	['GET', '/v1/projects/:project', (ctx) => json(200, projectById(ctx, ctx.params.project))],
	[
		'PATCH',
		'/v1/projects/:project',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project);
			requireRole(ctx, project.workspace_id, 'developer');
			requireScope(ctx, 'projects:write', project.id);
			const name = str(ctx.body, 'name');
			validate(nameRules('name', name, 64));
			if (
				ctx.db.projects.some(
					(p) =>
						p !== project &&
						p.workspace_id === project.workspace_id &&
						p.name.toLowerCase() === name.trim().toLowerCase()
				)
			) {
				fail(409, 'name_taken');
			}
			const from = project.name;
			project.name = name.trim();
			project.updated_at = now();
			audit(
				ctx,
				project.workspace_id,
				'project.renamed',
				{ type: 'project', id: project.id, name: project.name },
				{ project_id: project.id, metadata: { from } }
			);
			return json(200, project);
		}
	],
	[
		'DELETE',
		'/v1/projects/:project',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project);
			requireRole(ctx, project.workspace_id, 'admin');
			if (str(ctx.body, 'confirm_name') !== project.name) fail(422, 'confirmation_mismatch');
			const envIds = new Set(
				ctx.db.environments.filter((e) => e.project_id === project.id).map((e) => e.id)
			);
			dropDatabases(ctx.db, (d) => d.project_id === project.id);
			dropCompute(ctx.db, project.id);
			dropAddons(ctx.db, envIds);
			dropPillars(ctx.db, project.id);
			if (ctx.db.apps) delete ctx.db.apps[project.id];
			ctx.db.projects = ctx.db.projects.filter((p) => p !== project);
			ctx.db.environments = ctx.db.environments.filter((e) => !envIds.has(e.id));
			ctx.db.variables = ctx.db.variables.filter((v) => !envIds.has(v.environment_id));
			audit(
				ctx,
				project.workspace_id,
				'project.deleted',
				{ type: 'project', id: project.id, name: project.name },
				{ project_id: project.id }
			);
			return empty();
		}
	],

	// ---------------------------------------------------------------- environments
	[
		'GET',
		'/v1/projects/:project/environments',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project);
			const data = ctx.db.environments
				.filter((e) => e.project_id === project.id)
				.sort((a, b) =>
					a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'production' ? -1 : 1
				)
				.map((e) => ({
					...e,
					variables_count: ctx.db.variables.filter((v) => v.environment_id === e.id).length
				}));
			return json(200, { data });
		}
	],
	[
		'POST',
		'/v1/projects/:project/environments',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project);
			requireRole(ctx, project.workspace_id, 'developer');
			requireScope(ctx, 'projects:write', project.id);
			const name = str(ctx.body, 'name');
			validate([
				['name', /^[a-z0-9][a-z0-9-]{0,39}$/.test(name), name ? 'invalid_format' : 'required']
			]);
			if (ctx.db.environments.some((e) => e.project_id === project.id && e.name === name))
				fail(409, 'name_taken');
			const env = {
				id: uuid(),
				project_id: project.id,
				name,
				kind: 'preview' as const,
				created_at: now()
			};
			ctx.db.environments.push(env);
			addToPreview(ctx.db, project, env);
			audit(
				ctx,
				project.workspace_id,
				'environment.created',
				{ type: 'environment', id: env.id, name },
				{ project_id: project.id }
			);
			return json(201, { ...env, variables_count: 0 });
		}
	],
	[
		'DELETE',
		'/v1/environments/:env',
		(ctx) => {
			const { env, project } = environmentById(ctx, ctx.params.env);
			requireRole(ctx, project.workspace_id, 'developer');
			requireScope(ctx, 'projects:write', project.id);
			if (env.kind === 'production') fail(403, 'production_protected');
			dropDatabases(ctx.db, (d) => d.environment_id === env.id);
			dropEnvironmentCompute(ctx.db, project.id, env.id);
			dropAddons(ctx.db, new Set([env.id]));
			ctx.db.environments = ctx.db.environments.filter((e) => e !== env);
			ctx.db.variables = ctx.db.variables.filter((v) => v.environment_id !== env.id);
			audit(
				ctx,
				project.workspace_id,
				'environment.deleted',
				{ type: 'environment', id: env.id, name: env.name },
				{ project_id: project.id }
			);
			return empty();
		}
	],

	// ---------------------------------------------------------------- variables
	[
		'GET',
		'/v1/environments/:env/variables',
		(ctx) => {
			const { env } = environmentById(ctx, ctx.params.env);
			requireScope(ctx, 'variables:read');
			const data = ctx.db.variables
				.filter((v) => v.environment_id === env.id)
				.sort((a, b) => a.key.localeCompare(b.key))
				.map(({ key, managed, build, addon, updated_at, updated_by }) => ({
					key,
					managed,
					build: build ?? false,
					...(addon ? { addon } : {}),
					updated_at,
					updated_by
				}));
			return json(200, { data });
		}
	],
	[
		'PUT',
		'/v1/environments/:env/variables/:key',
		(ctx) => {
			const { env, project } = environmentById(ctx, ctx.params.env);
			requireRole(ctx, project.workspace_id, 'developer');
			requireScope(ctx, 'variables:write', project.id);
			const key = decodeURIComponent(ctx.params.key);
			const existing = ctx.db.variables.find((v) => v.environment_id === env.id && v.key === key);
			const { build } = ctx.body;
			// Whether builds see it can be said alone, once it has a value.
			const value =
				ctx.body.value === undefined && build !== undefined ? existing?.value : ctx.body.value;
			validate([
				['key', /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key), 'invalid_format'],
				['value', typeof value === 'string', 'required'],
				['value', typeof value !== 'string' || value.length <= 32768, 'too_long'],
				['build', build === undefined || typeof build === 'boolean', 'invalid_format']
			]);
			// Database URLs are written by the platform.
			if (existing?.managed) fail(409, 'variable_managed');
			if (ctx.principal!.kind === 'token' && env.kind === 'production') {
				const approval: MockApproval = {
					id: uuid(),
					workspace_id: project.workspace_id,
					status: 'pending',
					action: 'variable.set',
					resource: {
						project_id: project.id,
						project_name: project.name,
						environment_id: env.id,
						environment_name: env.name,
						environment_kind: env.kind,
						key,
						replaces_existing: Boolean(existing)
					},
					requested_by: actorOf(ctx.principal!),
					requested_at: now(),
					expires_at: new Date(Date.now() + 7 * DAY).toISOString(),
					decided_by: null,
					decided_at: null,
					note: null,
					value: value as string,
					reason: changeReason(ctx)
				};
				ctx.db.approvals.unshift(approval);
				audit(
					ctx,
					project.workspace_id,
					'approval.requested',
					{ type: 'variable', id: null, name: key },
					{ project_id: project.id, metadata: { environment: env.name } }
				);
				return json(202, approvalView(approval));
			}
			const variable = existing ?? {
				environment_id: env.id,
				key,
				value: '',
				managed: false,
				updated_at: now(),
				updated_by: actorOf(ctx.principal!)
			};
			// What runs has the value already when only the builds' part changes.
			if (value !== existing?.value) markConfigStale(ctx.db, project.id, env.id);
			variable.value = value as string;
			variable.build = (build as boolean | undefined) ?? existing?.build ?? isPublicKey(key);
			variable.updated_at = now();
			variable.updated_by = actorOf(ctx.principal!);
			if (!existing) ctx.db.variables.push(variable);
			audit(
				ctx,
				project.workspace_id,
				'variable.set',
				{ type: 'variable', id: null, name: key },
				{ project_id: project.id, metadata: { environment: env.name, replaced: Boolean(existing) } }
			);
			return json(200, {
				key,
				managed: false,
				build: variable.build,
				updated_at: variable.updated_at,
				updated_by: variable.updated_by
			});
		}
	],
	[
		'DELETE',
		'/v1/environments/:env/variables/:key',
		(ctx) => {
			const { env, project } = environmentById(ctx, ctx.params.env);
			requireRole(ctx, project.workspace_id, 'developer');
			requireScope(ctx, 'variables:write', project.id);
			const key = decodeURIComponent(ctx.params.key);
			const existing = ctx.db.variables.find((v) => v.environment_id === env.id && v.key === key);
			if (!existing) fail(404, 'not_found');
			if (existing!.managed) fail(409, 'variable_managed');
			if (ctx.principal!.kind === 'token' && env.kind === 'production') {
				const approval: MockApproval = {
					id: uuid(),
					workspace_id: project.workspace_id,
					status: 'pending',
					action: 'variable.delete',
					resource: {
						project_id: project.id,
						project_name: project.name,
						environment_id: env.id,
						environment_name: env.name,
						environment_kind: env.kind,
						key,
						replaces_existing: true
					},
					requested_by: actorOf(ctx.principal!),
					requested_at: now(),
					expires_at: new Date(Date.now() + 7 * DAY).toISOString(),
					decided_by: null,
					decided_at: null,
					note: null,
					value: null,
					reason: changeReason(ctx)
				};
				ctx.db.approvals.unshift(approval);
				return json(202, approvalView(approval));
			}
			ctx.db.variables = ctx.db.variables.filter((v) => v !== existing);
			markConfigStale(ctx.db, project.id, env.id);
			audit(
				ctx,
				project.workspace_id,
				'variable.deleted',
				{ type: 'variable', id: null, name: key },
				{ project_id: project.id, metadata: { environment: env.name } }
			);
			return empty();
		}
	],

	// ---------------------------------------------------------------- tokens
	[
		'GET',
		'/v1/workspaces/:ws/tokens',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'admin');
			const data = ctx.db.tokens
				.filter(
					(t) =>
						t.workspace_id === ws.id && (!t.expires_at || Date.parse(t.expires_at) > Date.now())
				)
				.sort((a, b) => b.created_at.localeCompare(a.created_at))
				.map(tokenView);
			return json(200, { data });
		}
	],
	[
		'POST',
		'/v1/workspaces/:ws/tokens',
		(ctx) => {
			const account = requireAccount(ctx);
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'admin');
			const name = str(ctx.body, 'name');
			const scopes = Array.isArray(ctx.body.scopes) ? (ctx.body.scopes as TokenScope[]) : [];
			const projectId = typeof ctx.body.project_id === 'string' ? ctx.body.project_id : null;
			// #41: missing or null means 30 days; there is no "never".
			const days = typeof ctx.body.expires_in_days === 'number' ? ctx.body.expires_in_days : 30;
			validate([
				...nameRules('name', name, 64),
				['scopes', scopes.length > 0, 'required'],
				[
					'scopes',
					scopes.every((s) => (TOKEN_SCOPES as readonly string[]).includes(s)),
					'invalid_format'
				],
				[
					'project_id',
					!projectId || ctx.db.projects.some((p) => p.id === projectId && p.workspace_id === ws.id),
					'invalid_format'
				],
				['expires_in_days', Number.isInteger(days) && days >= 1 && days <= 365, 'out_of_range']
			]);
			const secret = `oxt_${randomToken(32)}`;
			const token: MockToken = {
				id: uuid(),
				workspace_id: ws.id,
				name: name.trim(),
				prefix: secret.slice(0, 8),
				secret,
				scopes: [...new Set(scopes)],
				project_id: projectId,
				expires_at: new Date(Date.now() + days * DAY).toISOString(),
				last_used_at: null,
				created_by: { type: 'account', id: account.id, name: account.name },
				creator_id: account.id,
				created_at: now()
			};
			ctx.db.tokens.push(token);
			audit(
				ctx,
				ws.id,
				'token.created',
				{ type: 'token', id: token.id, name: token.name },
				{ metadata: { scopes: token.scopes } }
			);
			return json(201, { ...tokenView(token), token: secret });
		}
	],
	[
		'DELETE',
		'/v1/workspaces/:ws/tokens/:id',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			requireRole(ctx, ws.id, 'admin');
			const token = ctx.db.tokens.find((t) => t.id === ctx.params.id && t.workspace_id === ws.id);
			if (!token) fail(404, 'not_found');
			ctx.db.tokens = ctx.db.tokens.filter((t) => t !== token);
			audit(ctx, ws.id, 'token.revoked', { type: 'token', id: token!.id, name: token!.name });
			return empty();
		}
	],

	// ---------------------------------------------------------------- approvals
	[
		'GET',
		'/v1/workspaces/:ws/approvals',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			if (ctx.principal?.kind === 'token') requireScope(ctx, 'approvals:read');
			else requireRole(ctx, ws.id, 'admin');
			const status = ctx.url.searchParams.get('status');
			const projectId = ctx.url.searchParams.get('project_id');
			const items = ctx.db.approvals
				.filter((a) => a.workspace_id === ws.id)
				.map(approvalView)
				.filter((a) => !status || a.status === status)
				.filter((a) => !projectId || a.resource.project_id === projectId)
				.sort((a, b) => b.requested_at.localeCompare(a.requested_at));
			return json(200, paginate(ctx, items));
		}
	],
	[
		'GET',
		'/v1/approvals/:id',
		(ctx) => {
			const approval = ctx.db.approvals.find((a) => a.id === ctx.params.id);
			if (!approval) fail(404, 'not_found');
			workspaceById(ctx, approval!.workspace_id);
			return json(200, approvalWhole(approval!));
		}
	],
	[
		'POST',
		'/v1/approvals/:id/approve',
		(ctx) => {
			const account = requireAccount(ctx);
			const approval = ctx.db.approvals.find((a) => a.id === ctx.params.id);
			if (!approval) fail(404, 'not_found');
			requireRole(ctx, approval!.workspace_id, 'admin');
			if (approvalView(approval!).status !== 'pending') fail(409, 'approval_not_pending');
			// Refused while it is still pending when the setting has changed since.
			if (isDataApiRequest(approval!)) applyDataApiApproval(ctx, approval!);
			const actor: Actor = { type: 'account', id: account.id, name: account.name };
			const { environment_id: envId, key, project_id: projectId } = approval!.resource;
			const env = ctx.db.environments.find((e) => e.id === envId);
			const isVariable = approval!.action.startsWith('variable.') && key !== null;
			approval!.status = 'approved';
			approval!.decided_by = actor;
			approval!.decided_at = now();
			if (!isVariable) applyDatabaseApproval(ctx, approval!);
			const existing = ctx.db.variables.find((v) => v.environment_id === envId && v.key === key);
			// A variable that became managed (a database was created meanwhile) is left alone.
			if (isVariable && env && !existing?.managed) {
				if (approval!.action === 'variable.delete') {
					ctx.db.variables = ctx.db.variables.filter((v) => v !== existing);
				} else if (existing) {
					existing.value = approval!.value ?? '';
					existing.updated_at = now();
					existing.updated_by = approval!.requested_by;
				} else {
					ctx.db.variables.push({
						environment_id: envId,
						key: key,
						value: approval!.value ?? '',
						managed: false,
						updated_at: now(),
						updated_by: approval!.requested_by
					});
				}
			}
			approval!.value = null;
			audit(ctx, approval!.workspace_id, 'approval.approved', approvalResource(approval!), {
				project_id: projectId,
				metadata: { action: approval!.action }
			});
			return json(200, approvalView(approval!));
		}
	],
	[
		'POST',
		'/v1/approvals/:id/reject',
		(ctx) => {
			const account = requireAccount(ctx);
			const approval = ctx.db.approvals.find((a) => a.id === ctx.params.id);
			if (!approval) fail(404, 'not_found');
			requireRole(ctx, approval!.workspace_id, 'admin');
			if (approvalView(approval!).status !== 'pending') fail(409, 'approval_not_pending');
			const note = str(ctx.body, 'note').trim();
			validate([['note', note.length <= 500, 'too_long']]);
			approval!.status = 'rejected';
			approval!.decided_by = { type: 'account', id: account.id, name: account.name };
			approval!.decided_at = now();
			approval!.note = note || null;
			approval!.value = null;
			audit(ctx, approval!.workspace_id, 'approval.rejected', approvalResource(approval!), {
				project_id: approval!.resource.project_id,
				metadata: { action: approval!.action }
			});
			return json(200, approvalView(approval!));
		}
	],

	// ---------------------------------------------------------------- audit
	[
		'GET',
		'/v1/workspaces/:ws/audit',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.ws);
			if (ctx.principal?.kind === 'token') requireScope(ctx, 'audit:read');
			else requireRole(ctx, ws.id, 'admin');
			const action = ctx.url.searchParams.get('action');
			const actorType = ctx.url.searchParams.get('actor_type');
			const projectId = ctx.url.searchParams.get('project_id');
			const items = ctx.db.audit
				.filter((e) => e.workspace_id === ws.id)
				.filter((e) => !action || e.action.startsWith(action))
				.filter((e) => !actorType || e.actor.type === actorType)
				.filter((e) => !projectId || e.project_id === projectId)
				.map(({ workspace_id: _w, ...e }) => e);
			return json(200, paginate(ctx, items));
		}
	],

	// ---------------------------------------------------------------- fleet (operators only)
	['GET', '/v1/admin/overview', (ctx) => (requireOperator(ctx), json(200, overviewView(ctx.db)))],
	[
		'GET',
		'/v1/admin/nodes',
		(ctx) => {
			requireOperator(ctx);
			const q = ctx.url.searchParams;
			const pool = q.get('pool');
			const health = q.get('health');
			const removed = q.get('include_removed') === 'true';
			const data = ctx.db.nodes
				.filter((n) => removed || n.status !== 'removed')
				.filter((n) => !pool || n.pool === pool)
				.map((n) => nodeView(ctx.db, n))
				.filter((n) => !health || n.health === health)
				.sort((a, b) => a.pool.localeCompare(b.pool) || a.hostname.localeCompare(b.hostname));
			return json(200, { data });
		}
	],
	[
		'GET',
		'/v1/admin/nodes/:node',
		(ctx) => {
			requireOperator(ctx);
			const node = nodeOr404(ctx);
			return json(200, {
				...nodeView(ctx.db, node),
				instances: [
					...visibleInstances(ctx.db, (i) => i.node_id === node.id),
					...databaseInstanceViews(ctx.db, node.id)
				]
			});
		}
	],
	[
		'DELETE',
		'/v1/admin/nodes/:node',
		(ctx) => {
			requireOperator(ctx);
			const node = nodeOr404(ctx);
			if (node.status === 'removed') fail(404, 'not_found');
			if (!node.drained && nodeHealth(node) !== 'down') fail(409, 'node_not_drained');
			if (str(ctx.body, 'confirm_name') !== node.hostname) fail(422, 'confirmation_mismatch');
			node.status = 'removed';
			node.alive = false;
			ctx.db.instances = ctx.db.instances.filter((i) => i.node_id !== node.id);
			audit(ctx, null, 'node.removed', { type: 'node', id: node.id, name: node.hostname });
			return empty();
		}
	],
	...(
		[
			['cordon', ['ready'], 'cordoned', 'node.cordoned'],
			['uncordon', ['cordoned', 'draining'], 'ready', 'node.uncordoned'],
			['drain', ['ready', 'cordoned'], 'draining', 'node.draining']
		] as const
	).map(([verb, from, to, action]): [string, string, Handler] => [
		'POST',
		`/v1/admin/nodes/:node/${verb}`,
		(ctx) => {
			requireOperator(ctx);
			const node = nodeOr404(ctx);
			if (!(from as readonly string[]).includes(node.status)) fail(409, 'conflict');
			node.status = to;
			node.drained = false;
			audit(ctx, null, action, { type: 'node', id: node.id, name: node.hostname });
			tick(ctx.db);
			return json(200, nodeView(ctx.db, node));
		}
	]),
	[
		'GET',
		'/v1/admin/join-tokens',
		(ctx) => {
			requireOperator(ctx);
			const data = ctx.db.join_tokens
				.filter((t) => !t.used && Date.parse(t.expires_at) > Date.now())
				.map(({ id, pool, expires_at, created_by, created_at }) => ({
					id,
					pool,
					expires_at,
					created_by,
					created_at
				}));
			return json(200, { data });
		}
	],
	[
		'POST',
		'/v1/admin/join-tokens',
		(ctx) => {
			const account = requireOperator(ctx);
			const pool = str(ctx.body, 'pool') as Pool;
			const minutes =
				typeof ctx.body.expires_in_minutes === 'number' ? ctx.body.expires_in_minutes : 15;
			validate([
				['pool', (POOLS as readonly string[]).includes(pool), 'invalid_format'],
				[
					'expires_in_minutes',
					Number.isInteger(minutes) && minutes >= 5 && minutes <= 1440,
					'invalid_format'
				]
			]);
			const { token, command } = createJoinToken(ctx.db, pool, minutes, {
				type: 'account',
				id: account.id,
				name: account.name
			});
			audit(
				ctx,
				null,
				'join_token.created',
				{ type: 'join_token', id: token.id, name: pool },
				{
					metadata: { pool }
				}
			);
			const { id, expires_at, created_by, created_at } = token;
			return json(201, {
				id,
				pool,
				expires_at,
				created_by,
				created_at,
				token: token.secret,
				command
			});
		}
	],
	[
		'DELETE',
		'/v1/admin/join-tokens/:token',
		(ctx) => {
			requireOperator(ctx);
			const token = ctx.db.join_tokens.find((t) => t.id === ctx.params.token && !t.used);
			if (!token) fail(404, 'not_found');
			ctx.db.join_tokens = ctx.db.join_tokens.filter((t) => t !== token);
			audit(ctx, null, 'join_token.revoked', {
				type: 'join_token',
				id: token!.id,
				name: token!.pool
			});
			return empty();
		}
	],
	[
		'GET',
		'/v1/admin/workloads',
		(ctx) => {
			requireOperator(ctx);
			const data = [...ctx.db.workloads]
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((w) => workloadView(ctx.db, w));
			return json(200, { data });
		}
	],
	[
		'POST',
		'/v1/admin/workloads',
		(ctx) => {
			requireOperator(ctx);
			const name = str(ctx.body, 'name');
			const pool = str(ctx.body, 'pool') as Pool;
			const replicas = ctx.body.replicas;
			const spec = checkSpec(ctx.body.spec);
			validate([
				['name', /^[a-z0-9][a-z0-9-]{0,39}$/.test(name), 'invalid_format'],
				['pool', (POOLS as readonly string[]).includes(pool), 'invalid_format'],
				[
					'replicas',
					Number.isInteger(replicas) && (replicas as number) >= 0 && (replicas as number) <= 100,
					'invalid_format'
				]
			]);
			if (ctx.db.workloads.some((w) => w.name === name)) fail(409, 'name_taken');
			const workload = newWorkload(ctx.db, { name, pool, replicas: replicas as number, spec });
			audit(
				ctx,
				null,
				'workload.created',
				{ type: 'workload', id: workload.id, name },
				{
					metadata: { pool, replicas }
				}
			);
			tick(ctx.db);
			return json(201, workloadView(ctx.db, workload));
		}
	],
	[
		'GET',
		'/v1/admin/workloads/:workload',
		(ctx) => {
			requireOperator(ctx);
			const workload = workloadOr404(ctx);
			return json(200, {
				...workloadView(ctx.db, workload),
				instances: visibleInstances(ctx.db, (i) => i.workload_id === workload.id)
			});
		}
	],
	[
		'PATCH',
		'/v1/admin/workloads/:workload',
		(ctx) => {
			requireOperator(ctx);
			const workload = workloadOr404(ctx);
			const { replicas } = ctx.body;
			if (replicas !== undefined)
				validate([
					[
						'replicas',
						Number.isInteger(replicas) && (replicas as number) >= 0 && (replicas as number) <= 100,
						'invalid_format'
					]
				]);
			const spec = ctx.body.spec === undefined ? undefined : checkSpec(ctx.body.spec);
			const from = workload.replicas;
			if (typeof replicas === 'number') workload.replicas = replicas;
			if (spec && JSON.stringify(spec) !== JSON.stringify(workload.spec)) {
				workload.spec = spec;
				workload.generation += 1;
			}
			workload.updated_at = now();
			audit(
				ctx,
				null,
				'workload.updated',
				{ type: 'workload', id: workload.id, name: workload.name },
				{
					metadata: from !== workload.replicas ? { from, to: workload.replicas } : {}
				}
			);
			tick(ctx.db);
			return json(200, workloadView(ctx.db, workload));
		}
	],
	[
		'DELETE',
		'/v1/admin/workloads/:workload',
		(ctx) => {
			requireOperator(ctx);
			const workload = workloadOr404(ctx);
			if (str(ctx.body, 'confirm_name') !== workload.name) fail(422, 'confirmation_mismatch');
			ctx.db.workloads = ctx.db.workloads.filter((w) => w !== workload);
			ctx.db.instances = ctx.db.instances.filter((i) => i.workload_id !== workload.id);
			audit(ctx, null, 'workload.deleted', {
				type: 'workload',
				id: workload.id,
				name: workload.name
			});
			return empty();
		}
	],
	[
		'POST',
		'/v1/admin/instances/:instance/restart',
		(ctx) => {
			requireOperator(ctx);
			const instance = ctx.db.instances.find((i) => i.id === ctx.params.instance);
			if (!instance) fail(404, 'not_found');
			if (instance!.state !== 'running' && instance!.state !== 'failed') fail(409, 'conflict');
			instance!.state = 'starting';
			instance!.since = Date.now();
			instance!.restarts += 1;
			const view = instanceView(ctx.db, instance!);
			audit(
				ctx,
				null,
				'instance.restart_requested',
				{
					type: 'instance',
					id: instance!.id,
					name: view.workload_name
				},
				{ metadata: { node: view.node_hostname } }
			);
			return json(202, {
				id: uuid(),
				kind: 'instance.restart',
				node_id: instance!.node_id,
				state: 'pending',
				message: null,
				created_at: now()
			});
		}
	],
	[
		'GET',
		'/v1/admin/operators',
		(ctx) => {
			requireOperator(ctx);
			const data = ctx.db.operators.map((o) => {
				const a = ctx.db.accounts.find((x) => x.id === o.account_id)!;
				return operatorView(a, o.granted_at);
			});
			return json(200, { data });
		}
	],
	[
		'POST',
		'/v1/admin/operators',
		(ctx) => {
			requireOperator(ctx);
			const email = str(ctx.body, 'email').trim().toLowerCase();
			validate([['email', EMAIL.test(email), 'invalid_format']]);
			const account = ctx.db.accounts.find((a) => a.email === email);
			if (!account) fail(404, 'not_found');
			if (isOperator(ctx.db, account!.id)) fail(409, 'conflict');
			const grant = { account_id: account!.id, granted_at: now() };
			ctx.db.operators.push(grant);
			audit(ctx, null, 'operator.granted', {
				type: 'account',
				id: account!.id,
				name: account!.name
			});
			return json(201, operatorView(account!, grant.granted_at));
		}
	],
	[
		'DELETE',
		'/v1/admin/operators/:account',
		(ctx) => {
			requireOperator(ctx);
			const grant = ctx.db.operators.find((o) => o.account_id === ctx.params.account);
			if (!grant) fail(404, 'not_found');
			if (ctx.db.operators.length === 1) fail(409, 'last_operator');
			ctx.db.operators = ctx.db.operators.filter((o) => o !== grant);
			const account = ctx.db.accounts.find((a) => a.id === grant!.account_id)!;
			audit(ctx, null, 'operator.revoked', { type: 'account', id: account.id, name: account.name });
			return empty();
		}
	],
	[
		'GET',
		'/v1/admin/audit',
		(ctx) => {
			requireOperator(ctx);
			const action = ctx.url.searchParams.get('action');
			const items = ctx.db.audit
				.filter((e) => e.workspace_id === null)
				.filter((e) => !action || e.action.startsWith(action))
				.map(({ workspace_id: _w, ...e }) => e);
			return json(200, paginate(ctx, items));
		}
	],

	// ---------------------------------------------------------------- databases (./database-routes)
	...databaseRoutes,

	// ------------------------------------------- compute (./compute, the iteration-4 draft)
	...computeRoutes,
	...adminConsoleRoutes,
	...leavingRoutes,
	...analyticsV2Routes,
	...summaryRoutes,

	// ------------------------------------------- auth, billing, analytics (./pillars)
	...pillarRoutes,
	...webhookRoutes,
	...dataApiRoutes,
	...ledgerRoutes,
	...alertRoutes,
	...billingRoutes,
	...platformRoutes,
	...cloudRoutes,

	// ------------------------------------------- imports from Supabase and Vercel (./imports)
	...importRoutes,
	...instanceRoutes,
	...releaseRoutes,

	// ------------------------------------------- apps from docker-compose (./apps)
	...appRoutes,
	...addonRoutes,
	...sandboxRoutes,
	...gitRoutes
];

function nodeOr404(ctx: Ctx) {
	const node = ctx.db.nodes.find((n) => n.id === ctx.params.node);
	if (!node) fail(404, 'not_found');
	return node!;
}

function workloadOr404(ctx: Ctx) {
	const workload = ctx.db.workloads.find((w) => w.id === ctx.params.workload);
	if (!workload) fail(404, 'not_found');
	return workload!;
}

/** What an approval is about, for its audit events. */
function approvalResource(approval: MockApproval) {
	const {
		key,
		database_id: databaseId,
		database_ref: databaseRef,
		environment_name
	} = approval.resource;
	return key !== null
		? { type: 'variable', id: null, name: key }
		: { type: 'database', id: databaseId ?? null, name: databaseRef ?? environment_name };
}

function operatorView(a: MockAccount, grantedAt: string) {
	return {
		account_id: a.id,
		email: a.email,
		name: a.name,
		mfa_enabled: a.mfa_enabled,
		granted_at: grantedAt
	};
}

/** Light validation of a ContainerSpec; field names as the API reports them. */
function checkSpec(value: unknown): ContainerSpec {
	const spec = (value ?? {}) as Partial<ContainerSpec>;
	const cpu = spec.resources?.cpu_millis;
	const memory = spec.resources?.memory_bytes;
	validate([
		['spec.image', typeof spec.image === 'string' && spec.image.trim().length > 0, 'required'],
		[
			'spec.resources.cpu_millis',
			Number.isInteger(cpu) && cpu! >= 10 && cpu! <= 64000,
			'invalid_format'
		],
		[
			'spec.resources.memory_bytes',
			Number.isInteger(memory) && memory! >= 8 * 1024 * 1024,
			'invalid_format'
		],
		[
			'spec.sandbox',
			spec.sandbox === undefined || spec.sandbox === 'runc' || spec.sandbox === 'gvisor',
			'invalid_format'
		]
	]);
	return {
		image: spec.image!.trim(),
		command: spec.command ?? null,
		args: spec.args ?? null,
		env: spec.env ?? {},
		resources: { cpu_millis: cpu!, memory_bytes: memory! },
		ports: spec.ports ?? [],
		sandbox: spec.sandbox ?? 'runc',
		identity: spec.identity ?? null,
		network: spec.network ?? 'bridge',
		...(spec.host_ports ? { host_ports: spec.host_ports } : {}),
		health: spec.health ?? null
	};
}

const compiled = routes.map(([method, pattern, handler]) => {
	const names: string[] = [];
	const source = pattern.replace(/:([a-z]+)/g, (_, name: string) => {
		names.push(name);
		return '([^/]+)';
	});
	return { method, regex: new RegExp(`^${source}$`), names, handler };
});

function resolvePrincipal(db: MockDb, req: Request): Principal | null {
	const auth = req.headers.get('authorization');
	if (auth?.startsWith('Bearer ')) {
		const token = db.tokens.find((t) => t.secret === auth.slice(7).trim());
		if (!token || (token.expires_at && Date.parse(token.expires_at) < Date.now())) return null;
		token.last_used_at = now();
		return { kind: 'token', token };
	}
	const session = db.sessions.find((s) => s.id === db.current_session);
	if (!session) return null;
	session.last_seen_at = now();
	const account = db.accounts.find((a) => a.id === session.account_id);
	return account ? { kind: 'account', account, sessionId: session.id } : null;
}

const RECENT_SIGN_IN_MS = 10 * 60_000;
const ADMIN_ROLES = new Set(['admin', 'owner']);

/**
 * The actions that outlive a stolen session (README "Recent sign-in"): they need a sign-in or a
 * confirmation in the last 10 minutes. Bearer tokens never confirm, so only sessions are asked.
 */
const RECENT_SIGN_IN: [string, RegExp, ((body: Record<string, unknown>) => boolean)?][] = [
	['POST', /^\/v1\/databases\/[^/]+\/connection\/reveal$/],
	['POST', /^\/v1\/databases\/[^/]+\/credentials\/rotate$/],
	['POST', /^\/v1\/environments\/[^/]+\/auth\/secret-key\/rotate$/],
	['POST', /^\/v1\/projects\/[^/]+\/webhook-signing-key\/rotate$/],
	['POST', /^\/v1\/workspaces\/[^/]+\/tokens$/],
	['POST', /^\/v1\/workspaces\/[^/]+\/invitations$/, (b) => ADMIN_ROLES.has(String(b.role))],
	['PATCH', /^\/v1\/workspaces\/[^/]+\/members\/[^/]+$/, (b) => ADMIN_ROLES.has(String(b.role))],
	[
		'PUT',
		/^\/v1\/workspaces\/[^/]+\/auth$/,
		(b) => ['methods', 'google', 'providers', 'sender', 'custom_domain'].some((key) => key in b)
	],
	// Switching the Data API on, exposing another schema and letting the app's server skip RLS open
	// data; closing does not.
	[
		'PATCH',
		/^\/v1\/projects\/[^/]+\/data-api$/,
		(b) =>
			b.enabled === true ||
			Array.isArray(b.schemas) ||
			b.server_bypasses_rls === true ||
			b.realtime === true ||
			b.realtime_private_only === false
	],
	['PUT', /^\/v1\/workspaces\/[^/]+\/auth\/providers\/[^/]+$/],
	['POST', /^\/v1\/workspaces\/[^/]+\/auth\/providers$/],
	['DELETE', /^\/v1\/workspaces\/[^/]+\/auth\/providers\/[^/]+$/],
	['DELETE', /^\/v1\/workspaces\/[^/]+$/],
	['DELETE', /^\/v1\/projects\/[^/]+$/],
	['DELETE', /^\/v1\/databases\/[^/]+$/],
	['DELETE', /^\/v1\/projects\/[^/]+\/users\/[^/]+$/],
	['DELETE', /^\/v1\/workspaces\/[^/]+\/users\/[^/]+$/],
	// The installation's recovery key, its backup bucket and its release.
	['POST', /^\/v1\/instance\/backups\/recovery-key\/confirm$/],
	['POST', /^\/v1\/instance\/release\/upgrade$/],
	['PUT', /^\/v1\/instance\/settings\/[^/]+$/]
];

const isDataApiRequest = (approval: MockApproval) =>
	(approval.action as string) === 'data_api.update';

function needsRecentSignIn(
	db: MockDb,
	method: string,
	path: string,
	body: Record<string, unknown>
): boolean {
	// Approving an agent's request for the Data API is the switch itself.
	const approved = /^\/v1\/approvals\/([^/]+)\/approve$/.exec(path)?.[1];
	if (approved) return db.approvals.some((a) => a.id === approved && isDataApiRequest(a));
	return RECENT_SIGN_IN.some(
		([m, pattern, when]) => m === method && pattern.test(path) && (!when || when(body))
	);
}

/** Whether the mock implements `method path` (used by the contract coverage test). */
export function handles(method: string, path: string): boolean {
	return compiled.some((r) => r.method === method && r.regex.test(path));
}

export async function handle(db: MockDb, req: Request, url: URL): Promise<Response> {
	// The operator's review of transfer proofs happens between calls.
	reviewProofs(db);
	const path = url.pathname;
	// As the released server: what it does not have is not there, the balances are off.
	const refused = db.installed ? installedRefusal(req.method, path) : null;
	if (refused)
		return problemResponse(new Problem(refused, refused === 404 ? 'not_found' : 'not_supported'));
	const route = compiled.find((r) => r.method === req.method && r.regex.test(path));
	if (!route) {
		const exists = compiled.some((r) => r.regex.test(path));
		return problemResponse(new Problem(exists ? 405 : 404, exists ? 'bad_request' : 'not_found'));
	}
	const match = route.regex.exec(path)!;
	const params: Record<string, string> = {};
	route.names.forEach((name, i) => (params[name] = decodeURIComponent(match[i + 1] ?? '')));

	let body: Record<string, unknown> = {};
	if (req.method !== 'GET' && req.method !== 'HEAD') {
		const text = await req.text();
		if (text) {
			if (!req.headers.get('content-type')?.includes('application/json')) {
				return problemResponse(new Problem(403, 'csrf_rejected'));
			}
			try {
				body = JSON.parse(text) as Record<string, unknown>;
			} catch {
				return problemResponse(new Problem(400, 'bad_request'));
			}
		}
	}

	const principal = resolvePrincipal(db, req);
	if (req.headers.get('authorization') && !principal) {
		return problemResponse(new Problem(401, 'unauthenticated'));
	}
	// WS-04: interactive accounts that must use TOTP can read but not change anything until
	// they turn it on (except /v1/auth/*, /v1/me/*, /v1/invitations/*). Bearer tokens are never answered this way. Off with
	// sessionStorage['oxarium-mock-require-mfa'] = '0' (like REQUIRE_MFA=false on the server).
	if (
		principal?.kind === 'account' &&
		!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
		!path.startsWith('/v1/auth/') &&
		path !== '/v1/me' &&
		!path.startsWith('/v1/me/') &&
		// Accepting an invitation is allowed (it may be what makes the account need TOTP).
		!path.startsWith('/v1/invitations/') &&
		mfaRequired(db, principal.account) &&
		(typeof sessionStorage === 'undefined' ||
			sessionStorage.getItem('oxarium-mock-require-mfa') !== '0')
	) {
		return problemResponse(new Problem(403, 'mfa_setup_required'));
	}
	if (principal?.kind === 'account' && needsRecentSignIn(db, req.method, path, body)) {
		const session = db.sessions.find((x) => x.id === principal.sessionId);
		// Tests make the session old: sessionStorage['oxarium-mock-stale-sign-in'] = '1'.
		if (
			session &&
			typeof sessionStorage !== 'undefined' &&
			sessionStorage.getItem('oxarium-mock-stale-sign-in') === '1'
		) {
			sessionStorage.removeItem('oxarium-mock-stale-sign-in');
			session.confirmed_at = new Date(Date.now() - 60 * 60_000).toISOString();
		}
		const at = Date.parse(session?.confirmed_at ?? session?.created_at ?? '');
		if (!(Date.now() - at < RECENT_SIGN_IN_MS)) {
			return problemResponse(new Problem(403, 'recent_sign_in_required'));
		}
	}
	tick(db);
	tickDatabases(db);
	tickCompute(db);
	tickFiles(db);
	tickApps(db);
	tickAddons(db);
	tickSandboxes(db);
	try {
		return await route.handler({ db, req, url, params, body, principal });
	} catch (error) {
		if (error instanceof Problem) return problemResponse(error);
		console.error('[mock] handler failed', error);
		return problemResponse(new Problem(500, 'internal'));
	}
}
