// The app store's words for what the API names with a code.
import { m } from '#lib/paraglide/messages.js';
import type { AppCategory, AppDatabase, AppFinding } from './api';

/** In the order the filter lists them. */
export const CATEGORY: Record<AppCategory, () => string> = {
	website: m.apps_cat_website,
	documents: m.apps_cat_documents,
	files: m.apps_cat_files,
	media: m.apps_cat_media,
	chat: m.apps_cat_chat,
	email: m.apps_cat_email,
	business: m.apps_cat_business,
	automation: m.apps_cat_automation,
	ai: m.apps_cat_ai,
	analytics: m.apps_cat_analytics,
	monitoring: m.apps_cat_monitoring,
	database: m.apps_cat_database,
	development: m.apps_cat_development,
	security: m.apps_cat_security,
	reading: m.apps_cat_reading,
	other: m.apps_cat_other
};
export const CATEGORIES = Object.keys(CATEGORY) as AppCategory[];

const FINDING: Record<Exclude<AppFinding['code'], 'invalid'>, () => string> = {
	host_path: m.apps_find_host_path,
	docker_socket: m.apps_find_docker_socket,
	privileged: m.apps_find_privileged,
	host_network: m.apps_find_host_network,
	capability: m.apps_find_capability,
	build_not_here: m.apps_find_build_not_here,
	file_not_here: m.apps_find_file_not_here,
	outside_repository: m.apps_find_outside_repository,
	dockerfile_missing: m.apps_find_dockerfile_missing,
	stage_missing: m.apps_find_stage_missing,
	code_missing: m.apps_find_code_missing,
	file_missing: m.apps_find_file_missing,
	file_unfit: m.apps_find_file_unfit,
	image_missing: m.apps_find_image_missing,
	image_not_found: m.apps_find_image_not_found,
	image_wrong_platform: m.apps_find_image_wrong_platform,
	not_allowed: m.apps_find_not_allowed,
	not_manageable: m.apps_find_not_manageable,
	shared_disk: m.apps_find_shared_disk,
	folder_to_disk: m.apps_find_folder_to_disk,
	disk_added: m.apps_find_disk_added,
	env_file: m.apps_find_env_file,
	for_developing: m.apps_find_for_developing,
	own_address: m.apps_find_own_address,
	needs_answer: m.apps_find_needs_answer,
	port_not_opened: m.apps_find_port_not_opened,
	not_followed: m.apps_find_not_followed,
	not_started: m.apps_find_not_started,
	replaced: m.apps_find_replaced,
	not_needed: m.apps_find_not_needed,
	too_much_memory: m.apps_find_too_much_memory,
	disk_full: m.apps_find_disk_full
};

/**
 * One finding as a sentence. A mistake in the file itself keeps the reader's own words, as a
 * database's do in the SQL console: they say what is wrong with this line, ours could not.
 */
export function findingText(finding: AppFinding): string {
	const own = finding.message.slice(0, 300);
	if (finding.code === 'invalid') return own || m.error_compose_invalid();
	return FINDING[finding.code]?.() ?? own;
}

/** Whose Postgres a service of the app gets. */
export const databaseText = (database: Pick<AppDatabase, 'shared'>): string =>
	database.shared ? m.apps_db_shared() : m.apps_db_own();
