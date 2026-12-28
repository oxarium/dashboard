// Words and tones for what compute reports. Tone is never the only signal: StatusBadge pairs it
// with text and a shape.
import type { StatusView } from '#lib/features/fleet/status.js';
import { formatNumber } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import type {
	CronRun,
	Deployment,
	DeploymentBuild,
	DeploymentStatus,
	Domain,
	DomainStatus,
	LogLine,
	LogStream,
	ServiceKind,
	ServiceRuntime,
	ServiceStatus
} from './api';
import type { TerminalEnd, TerminalProblem } from './terminal';

export const KIND: Record<ServiceKind, () => string> = {
	web: m.compute_kind_web,
	api: m.compute_kind_api,
	worker: m.compute_kind_worker,
	cron: m.compute_kind_cron
};

const SERVICE: Record<ServiceStatus, () => StatusView> = {
	not_deployed: () => ({ label: m.compute_status_not_deployed(), tone: 'neutral' }),
	starting: () => ({ label: m.compute_status_starting(), tone: 'progress' }),
	running: () => ({ label: m.compute_status_running(), tone: 'success' }),
	sleeping: () => ({ label: m.compute_status_sleeping(), tone: 'idle' }),
	// Paused by its owner or after a week without requests (Free): visits do not wake it.
	paused: () => ({ label: m.compute_status_paused(), tone: 'idle' }),
	scheduled: () => ({ label: m.compute_status_scheduled(), tone: 'idle' }),
	degraded: () => ({ label: m.compute_status_degraded(), tone: 'warning' }),
	failed: () => ({ label: m.compute_status_failed(), tone: 'danger' }),
	stopped: () => ({ label: m.compute_status_stopped(), tone: 'neutral' })
};
/** One that was only there to do its work has not stopped: it is done (apps.md "What may end"). */
export const serviceStatusView = (service: Pick<ServiceRuntime, 'status' | 'ended'>): StatusView =>
	service.ended ? { label: m.compute_status_done(), tone: 'neutral' } : SERVICE[service.status]();

/**
 * `image_lost` and `disk_lost`: after a restore on a new server, a service whose image or disk was
 * on the old one waits (self-host.md).
 */
export type ServiceProblem = NonNullable<ServiceRuntime['status_message']>;
const PROBLEM: Record<ServiceProblem, () => string> = {
	crash_loop: m.compute_problem_crash_loop,
	image_lost: m.compute_problem_image_lost,
	disk_lost: m.compute_problem_disk_lost,
	out_of_memory: m.compute_problem_out_of_memory,
	unhealthy: m.compute_problem_unhealthy,
	image_pull_failed: m.compute_problem_image_pull_failed,
	unschedulable: m.compute_problem_unschedulable,
	node_down: m.compute_problem_node_down,
	sandbox_unavailable: m.compute_problem_sandbox_unavailable
};
/**
 * On the hosted edition the servers are ours, not the reader's: a fault of them is said as a
 * fault on our side, never as a server, a node or its room (owner, all-cloud-plans.md).
 */
const HOSTED_PROBLEM: Partial<Record<keyof typeof PROBLEM, () => string>> = {
	unschedulable: m.compute_problem_unschedulable_hosted,
	node_down: m.compute_problem_node_down_hosted
};
/** The image went with the old server: only a new deployment brings the service back. */
export const imageLost = (code: ServiceProblem | null): boolean => code === 'image_lost';
export const serviceProblem = (code: ServiceProblem | null, hosted = false): string | null =>
	code ? ((hosted && HOSTED_PROBLEM[code]) || PROBLEM[code])() : null;

const DEPLOYMENT: Record<DeploymentStatus, () => StatusView> = {
	awaiting_upload: () => ({ label: m.compute_deploy_status_awaiting_upload(), tone: 'neutral' }),
	queued: () => ({ label: m.compute_deploy_status_queued(), tone: 'progress' }),
	building: () => ({ label: m.compute_deploy_status_building(), tone: 'progress' }),
	planned: () => ({ label: m.compute_deploy_status_planned(), tone: 'progress' }),
	awaiting_approval: () => ({
		label: m.compute_deploy_status_awaiting_approval(),
		tone: 'warning'
	}),
	migrating: () => ({ label: m.compute_deploy_status_migrating(), tone: 'progress' }),
	releasing: () => ({ label: m.compute_deploy_status_releasing(), tone: 'progress' }),
	ready: () => ({ label: m.compute_deploy_status_ready(), tone: 'success' }),
	failed: () => ({ label: m.compute_deploy_status_failed(), tone: 'danger' }),
	canceled: () => ({ label: m.compute_deploy_status_canceled(), tone: 'neutral' }),
	superseded: () => ({ label: m.compute_deploy_status_superseded(), tone: 'neutral' })
};
export const deploymentStatusView = (status: DeploymentStatus): StatusView => DEPLOYMENT[status]();
/** An app's update stops nothing before every image of it is on the server. */
export const imagesText = (images: NonNullable<Deployment['awaited_images']>): string =>
	m.compute_deploy_images({
		held: formatNumber(images.held),
		needed: formatNumber(images.needed)
	});

const FAILURE: Record<NonNullable<Deployment['status_message']>, () => string> = {
	config_invalid: m.compute_deploy_failure_config_invalid,
	detection_failed: m.compute_deploy_failure_detection_failed,
	start_command_required: m.compute_deploy_failure_start_command_required,
	source_fetch_failed: m.compute_deploy_failure_source_fetch_failed,
	build_failed: m.compute_deploy_failure_build_failed,
	build_out_of_memory: m.compute_deploy_failure_build_out_of_memory,
	build_timeout: m.compute_deploy_failure_build_timeout,
	image_pull_failed: m.compute_deploy_failure_image_pull_failed,
	migration_failed: m.compute_deploy_failure_migration_failed,
	migration_changed: m.compute_deploy_failure_migration_changed,
	release_command_failed: m.compute_deploy_failure_release_command_failed,
	unhealthy: m.compute_deploy_failure_unhealthy,
	insufficient_capacity: m.compute_deploy_failure_insufficient_capacity,
	approval_rejected: m.compute_deploy_failure_approval_rejected,
	approval_expired: m.compute_deploy_failure_approval_expired,
	backup_failed: m.compute_deploy_failure_backup_failed,
	restore_failed: m.compute_deploy_failure_restore_failed,
	internal: m.compute_deploy_failure_internal
};
const HOSTED_FAILURE: Partial<Record<keyof typeof FAILURE, () => string>> = {
	insufficient_capacity: m.compute_deploy_failure_insufficient_capacity_hosted
};
export const deploymentFailure = (
	code: Deployment['status_message'],
	hosted = false
): string | null => (code ? ((hosted && HOSTED_FAILURE[code]) || FAILURE[code])() : null);
/** The same for one deployment: where somebody has to choose, no framework is missing. */
export function failureOf(
	{ status_message, choice }: Pick<Deployment, 'status_message' | 'choice'>,
	hosted = false
): string | null {
	if (!choice) return deploymentFailure(status_message, hosted);
	return choice.compose && choice.apps.length < 2
		? m.choice_found_file({ file: choice.compose.file })
		: m.choice_found();
}

/** The stages a deployment walks through, in order (compute.md, "Status"). */
export const STAGES = ['queued', 'building', 'migrating', 'releasing', 'ready'] as const;
export type Stage = (typeof STAGES)[number];
const STAGE_OF: Partial<Record<DeploymentStatus, Stage>> = {
	awaiting_upload: 'queued',
	queued: 'queued',
	building: 'building',
	planned: 'migrating',
	awaiting_approval: 'migrating',
	migrating: 'migrating',
	releasing: 'releasing',
	ready: 'ready'
};
/** Index of the stage a deployment is in; -1 once it ended without becoming ready. */
export const stageIndex = (status: DeploymentStatus): number => stageOf(STAGES, status);
/** What a compose file lists brings no migrations. Its images are finished, or its repository has them built. */
const APP_STAGES: readonly Stage[] = ['queued', 'releasing', 'ready'];
const BUILT_APP_STAGES: readonly Stage[] = ['queued', 'building', 'releasing', 'ready'];
export type DeploymentOrigin = Pick<Deployment['source'], 'type' | 'compose_file'>;
export const stagesOf = ({ type, compose_file }: DeploymentOrigin): readonly Stage[] =>
	type === 'compose' ? APP_STAGES : compose_file ? BUILT_APP_STAGES : STAGES;
/** Where in `stages` a deployment is, as `stageIndex` says it for all of them. */
export function stageOf(stages: readonly Stage[], status: DeploymentStatus): number {
	const stage = STAGE_OF[status];
	if (!stage) return -1;
	const at = stages.indexOf(stage);
	// Where others migrate, an app waits for the backup before its update.
	return at < 0 ? stages.indexOf('releasing') : at;
}
export const STAGE_LABEL: Record<Stage, () => string> = {
	queued: m.compute_deploy_status_queued,
	building: m.compute_deploy_status_building,
	migrating: m.compute_deploy_status_migrating,
	releasing: m.compute_deploy_status_releasing,
	ready: m.compute_deploy_status_ready
};

const BUILD: Record<DeploymentBuild['state'], () => StatusView> = {
	pending: () => ({ label: m.compute_deploy_build_pending(), tone: 'neutral' }),
	building: () => ({ label: m.compute_deploy_build_building(), tone: 'progress' }),
	succeeded: () => ({ label: m.compute_deploy_build_succeeded(), tone: 'success' }),
	failed: () => ({ label: m.compute_deploy_build_failed(), tone: 'danger' }),
	skipped: () => ({ label: m.compute_deploy_build_skipped(), tone: 'neutral' })
};
export const buildView = (build: DeploymentBuild): StatusView =>
	build.reused ? { label: m.compute_deploy_build_reused(), tone: 'success' } : BUILD[build.state]();

/** What a deployment is, in a few words: the commit message, or where its images came from. */
export function deploymentTitle(deployment: Deployment, numberOf: (id: string) => number | null) {
	const { source } = deployment;
	if (source.type === 'deployment') {
		if (source.kind === 'rollback') {
			const number = source.deployment_id ? numberOf(source.deployment_id) : null;
			return m.compute_deploy_source_rollback({ number: number ?? '?' });
		}
		if (source.kind === 'promote') return m.compute_deploy_source_promote();
		if (source.kind === 'restart') return m.compute_deploy_source_restart();
	}
	if (deployment.git?.message) return deployment.git.message;
	if (source.type === 'compose') return m.compute_deploy_source_compose();
	return source.type === 'upload'
		? m.compute_deploy_source_upload()
		: m.compute_deploy_source_images();
}

const DOMAIN: Record<DomainStatus, () => StatusView> = {
	pending_verification: () => ({
		label: m.compute_domain_status_pending_verification(),
		tone: 'warning'
	}),
	pending_dns: () => ({ label: m.compute_domain_status_pending_dns(), tone: 'warning' }),
	issuing: () => ({ label: m.compute_domain_status_issuing(), tone: 'progress' }),
	active: () => ({ label: m.compute_domain_status_active(), tone: 'success' }),
	failed: () => ({ label: m.compute_domain_status_failed(), tone: 'danger' })
};
export const domainStatusView = (status: DomainStatus): StatusView => DOMAIN[status]();

const DOMAIN_PROBLEM: Record<NonNullable<Domain['status_message']>, () => string> = {
	dns_mismatch: m.compute_domain_problem_dns_mismatch,
	acme_failed: m.compute_domain_problem_acme_failed,
	caa_forbids: m.compute_domain_problem_caa_forbids,
	verification_timeout: m.compute_domain_problem_verification_timeout
};
export const domainProblem = (code: Domain['status_message']): string | null =>
	code ? DOMAIN_PROBLEM[code]() : null;

/** The certificate authority said no (compute.md "The ACME client"); the DNS is not the problem. */
export const refusedByCa = (domain: Domain): boolean =>
	domain.status === 'failed' &&
	(domain.status_message === 'acme_failed' || domain.status_message === 'caa_forbids');

/** A refused domain may be tried again once an hour, counted from its last check. */
const REISSUE_EVERY_MS = 3_600_000;
/** When a refused domain can be tried again, or null when that is now. */
export function retryAt(domain: Domain, nowMs: number): string | null {
	if (!refusedByCa(domain) || !domain.checked_at) return null;
	const at = Date.parse(domain.checked_at) + REISSUE_EVERY_MS;
	return at > nowMs ? new Date(at).toISOString() : null;
}

/** Its DNS records are still to be created or corrected: the only time they are worth showing. */
export const needsRecords = (domain: Domain): boolean =>
	domain.kind === 'custom' &&
	domain.status !== 'active' &&
	domain.status !== 'issuing' &&
	!refusedByCa(domain);

const RUN: Record<CronRun['state'], () => StatusView> = {
	running: () => ({ label: m.compute_run_running(), tone: 'progress' }),
	succeeded: () => ({ label: m.compute_run_succeeded(), tone: 'success' }),
	failed: () => ({ label: m.compute_run_failed(), tone: 'danger' }),
	timeout: () => ({ label: m.compute_run_timeout(), tone: 'danger' }),
	skipped_overlap: () => ({ label: m.compute_run_skipped_overlap(), tone: 'neutral' })
};
export const runView = (run: CronRun): StatusView => RUN[run.state]();

export const STREAM: Record<LogStream, () => string> = {
	stdout: m.compute_logs_stream_stdout,
	stderr: m.compute_logs_stream_stderr,
	system: m.compute_logs_stream_system,
	build: m.compute_logs_stream_build
};

/** One key a line, the same when others come in before or after it. Lines of one moment are counted. */
export function lineKeys(lines: readonly Pick<LogLine, 'ts'>[]): string[] {
	const seen = new Map<string, number>();
	return lines.map(({ ts }) => {
		const n = seen.get(ts) ?? 0;
		seen.set(ts, n + 1);
		return `${ts}-${n}`;
	});
}

/** 300 → "5 min", 3600 → "1 h" ("5 menit", "1 jam"): idle time before a service sleeps. */
export function idleDuration(seconds: number): string {
	if (seconds % 3600 === 0) return m.duration_hours({ count: seconds / 3600 });
	if (seconds >= 60) return m.duration_minutes({ count: Math.round(seconds / 60) });
	return m.duration_seconds({ count: seconds });
}

/** Memory in use across a service's instances, or null when nothing reports. */
export function memoryUsed(runtime: ServiceRuntime): number | null {
	const reported = runtime.instances.filter((one) => one.memory_bytes != null);
	if (reported.length === 0) return null;
	return reported.reduce((sum, one) => sum + (one.memory_bytes ?? 0), 0);
}

/** A service of an app: its compose file says what it may take, and nobody changes that here. */
export const ofComposeFile = (runtime: Pick<ServiceRuntime, 'resources'>): boolean =>
	runtime.resources.memory_max_bytes !== undefined;

/** Whether there is anything to scale: an app's database with its disk runs once, and that is all. */
export const canScale = (
	runtime: Pick<ServiceRuntime, 'kind' | 'resources' | 'max_replicas' | 'ended'>
): boolean =>
	!runtime.ended &&
	(!ofComposeFile(runtime) ||
		runtime.max_replicas !== 1 ||
		runtime.kind === 'web' ||
		runtime.kind === 'api');

/** What a service's instances may take together. null: what the server has. */
export function memoryLimit(
	runtime: Pick<ServiceRuntime, 'resources' | 'instances'>
): number | null {
	const { memory_bytes: size, memory_max_bytes: limit = size } = runtime.resources;
	return limit === null ? null : limit * Math.max(1, runtime.instances.length);
}

const NOTHING_RUNS: ReadonlySet<ServiceStatus> = new Set(['not_deployed', 'stopped', 'paused']);
/** Whether a shell can be opened in it: its container runs, or wakes up for it (exec.md). */
export const hasTerminal = (
	runtime: Pick<ServiceRuntime, 'kind' | 'runtime' | 'status' | 'deployment_id'>
): boolean =>
	runtime.kind !== 'cron' &&
	runtime.runtime !== 'static' &&
	runtime.deployment_id !== null &&
	!NOTHING_RUNS.has(runtime.status);

const TERMINAL_PROBLEM: Record<TerminalProblem, () => string> = {
	not_found: m.compute_terminal_end_no_shell,
	no_shell: m.compute_terminal_end_no_shell,
	not_started: m.compute_terminal_end_not_started,
	container_ended: m.compute_terminal_end_container,
	idle: m.compute_terminal_end_idle,
	access_ended: m.compute_terminal_end_access,
	unknown_end: m.compute_terminal_end_unknown,
	lost: m.compute_terminal_end_lost
};
/** Why the terminal is over, in one sentence. */
export const terminalEnd = ({ exitCode, problem }: TerminalEnd): string =>
	problem
		? (TERMINAL_PROBLEM[problem] ?? m.compute_terminal_end_unknown)()
		: exitCode
			? m.compute_terminal_end_code({ code: exitCode })
			: m.compute_terminal_end();

/** The short form people recognise: the first seven characters of a commit. */
export const shortSha = (sha: string | null | undefined): string | null =>
	sha ? sha.slice(0, 7) : null;
