// What the app store's screens work out by themselves: finding an app, a free name for a project,
// which answers are still missing, which of the dropped files is which. Pure, so it is tested alone.
import type {
	AppCategory,
	AppFinding,
	AppQuestion,
	AppSettings,
	AppSummary,
	AppTranslations
} from './api';

/** Lower case, without accents or marks: "Uptime-Kuma" is found by "uptime kuma". */
const plain = (text: string): string =>
	text
		.toLowerCase()
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();

/**
 * The apps that hold every word of `query`, the best first: a name that starts with it, a name that
 * holds it, a tag, then the description, in whichever language it has one. Without a query all of
 * them, by name.
 */
export function findApps(
	apps: readonly AppSummary[],
	query: string,
	category: AppCategory | '' = ''
): AppSummary[] {
	const words = plain(query).split(' ').filter(Boolean);
	const whole = words.join(' ');
	const found: { app: AppSummary; rank: number }[] = [];
	for (const app of apps) {
		if (category && app.category !== category) continue;
		const name = plain(app.name);
		const tags = app.tags.map(plain);
		const texts = [
			app.description,
			...Object.values(app.translations).map((one) => one.description)
		];
		const rest = `${plain(app.slug)} ${tags.join(' ')} ${plain(texts.join(' '))} ${app.category}`;
		if (!words.every((word) => name.includes(word) || rest.includes(word))) continue;
		const rank = !whole
			? 0
			: name.startsWith(whole)
				? 0
				: name.includes(whole)
					? 1
					: tags.some((tag) => tag.startsWith(whole))
						? 2
						: 3;
		found.push({ app, rank });
	}
	return found
		.sort((a, b) => a.rank - b.rank || a.app.name.localeCompare(b.app.name))
		.map(({ app }) => app);
}

/** The categories that have an app, in the order of `order`. */
export function categoriesOf(
	apps: readonly AppSummary[],
	order: readonly AppCategory[]
): AppCategory[] {
	const present = new Set(apps.map((app) => app.category));
	return order.filter((category) => present.has(category));
}

/** What most people come for: the store opens with these, as far as the catalogue has them. */
export const POPULAR = [
	'wordpress',
	'nextcloud',
	'n8n',
	'immich',
	'vaultwarden',
	'ghost',
	'uptime-kuma',
	'grafana'
];

/**
 * The popular ones, then all of them by what they are for, in the order of `order`. One of a
 * category that this console does not know yet (the catalogue is newer than it) stands under
 * "other", never nowhere.
 */
export function inGroups(
	apps: readonly AppSummary[],
	order: readonly AppCategory[]
): { category: AppCategory | 'popular'; apps: AppSummary[] }[] {
	const popular = POPULAR.flatMap((slug) => apps.find((app) => app.slug === slug) ?? []);
	const known = new Set<string>(order);
	const groups = new Map<AppCategory, AppSummary[]>(order.map((category) => [category, []]));
	for (const app of apps) groups.get(known.has(app.category) ? app.category : 'other')?.push(app);
	return [['popular', popular] as const, ...groups]
		.filter(([, inIt]) => inIt.length > 0)
		.map(([category, inIt]) => ({ category, apps: inIt }));
}

export const PROJECT_NAME_MAX = 64;

/** `name`, or "name 2", "name 3" when the workspace has a project of that name already. */
export function freeName(name: string, taken: readonly string[]): string {
	const used = new Set(taken.map((one) => one.trim().toLowerCase()));
	const base = name.trim().slice(0, PROJECT_NAME_MAX - 4);
	if (!used.has(base.toLowerCase())) return base;
	for (let i = 2; ; i += 1) if (!used.has(`${base.toLowerCase()} ${i}`)) return `${base} ${i}`;
}

/**
 * What the catalogue says of an app in `locale`; whatever is missing there is said in English. Takes
 * the settings somebody is still typing too, so it trusts nothing about their shape.
 */
export const textsIn = (
	translations: AppTranslations | null | undefined,
	locale: string
): AppTranslations[string] => translations?.[locale] ?? {};

/** The questions of a form, asked in `locale` where the settings know how. */
export function questionsIn(
	questions: readonly AppQuestion[],
	translations: AppTranslations | null | undefined,
	locale: string
): AppQuestion[] {
	const { ask } = textsIn(translations, locale);
	return questions.map((one) => ({ ...one, label: ask?.[one.name] ?? one.label }));
}

/** Who has to be asked: a question with neither an answer nor a default, unless it is optional. */
export const unanswered = (
	questions: readonly AppQuestion[],
	values: Readonly<Record<string, string>>
): AppQuestion[] =>
	questions.filter(
		(question) => !question.optional && question.default === null && !values[question.name]?.trim()
	);

/** The answers worth sending: what was typed and is not the default anyway. */
export function answers(
	questions: readonly { name: string; default: string | null }[],
	values: Readonly<Record<string, string>>
): Record<string, string> {
	const out: Record<string, string> = {};
	for (const { name, default: usual } of questions) {
		const value = values[name];
		if (value !== undefined && value.trim() !== '' && value !== usual) out[name] = value;
	}
	return out;
}

/** The `oxarium.json` in the editor: empty is none, anything but an object is a mistake. */
export type SettingsText =
	{ ok: true; settings: AppSettings | undefined } | { ok: false; line: number | null };

export function readSettings(text: string): SettingsText {
	if (text.trim() === '') return { ok: true, settings: undefined };
	try {
		const value: unknown = JSON.parse(text);
		if (typeof value === 'object' && value !== null && !Array.isArray(value))
			return { ok: true, settings: value as AppSettings };
		return { ok: false, line: 1 };
	} catch (error) {
		// "… at position 41 …" is all the browsers agree on, and not all of them say it.
		const at = /position (\d+)/.exec(error instanceof Error ? error.message : '')?.[1];
		return { ok: false, line: at ? text.slice(0, Number(at)).split('\n').length : null };
	}
}

/** Which of the two files somebody dropped: by its name, else by how it begins. */
export const isSettingsFile = (name: string, text: string): boolean =>
	/\.json$/i.test(name) || (!/\.ya?ml$/i.test(name) && text.trimStart().startsWith('{'));

/** A project's name for a file: its own `name:`, else the folder or file it came from. */
export function nameOf(compose: string, file: string | null): string {
	const own = /^name:\s*["']?([A-Za-z0-9][\w .-]*?)["']?\s*(?:#.*)?$/m.exec(compose)?.[1];
	if (own) return own;
	const stem = file?.replace(/\.(ya?ml)$/i, '') ?? '';
	return /^(docker-)?compose([.-].*)?$/i.test(stem) ? '' : stem;
}

/** Where line `line` (from 1) begins and ends in `text`, for the caret. */
export function lineRange(text: string, line: number): { start: number; end: number } {
	const lines = text.split('\n');
	const index = Math.min(Math.max(1, line), lines.length) - 1;
	const start = lines.slice(0, index).reduce((sum, one) => sum + one.length + 1, 0);
	return { start, end: start + (lines[index]?.length ?? 0) };
}

/** What stands in the way of a file. A question without an answer is asked, and is no mistake. */
export const inTheWay = (findings: readonly AppFinding[]): AppFinding[] =>
	findings.filter((one) => one.code !== 'needs_answer');

/** What stands in the way first, then what is done differently, each from top to bottom. */
export const inOrder = (findings: readonly AppFinding[]): AppFinding[] =>
	[...findings].sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity) || 0);
