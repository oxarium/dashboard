import { describe, expect, it } from 'vitest';
import type { AppFinding, AppQuestion, AppSummary } from './api';
import {
	answers,
	categoriesOf,
	findApps,
	freeName,
	inGroups,
	inOrder,
	isSettingsFile,
	lineRange,
	nameOf,
	questionsIn,
	readSettings,
	textsIn,
	unanswered
} from './model';

const app = (name: string, extra: Partial<AppSummary> = {}): AppSummary => ({
	slug: name.toLowerCase().replaceAll(' ', '-'),
	name,
	description: '',
	category: 'other',
	tags: [],
	memory_mb: 100,
	managed: [],
	gives: [],
	alone: true,
	logo_url: '',
	revision: '1',
	translations: {},
	...extra
});
const APPS = [
	app('WordPress', { category: 'website', tags: ['blog', 'cms'], description: 'Websites.' }),
	app('Uptime Kuma', { category: 'monitoring', tags: ['status page'] }),
	app('Ghost', { category: 'website', tags: ['blog'], description: 'A blog with members.' }),
	app('Nextcloud', { category: 'files', description: 'Files, calendars and contacts.' })
];
const names = (query: string, category: Parameters<typeof findApps>[2] = '') =>
	findApps(APPS, query, category).map((one) => one.name);

describe('finding an app', () => {
	it('lists all of them by name without a query', () => {
		expect(names('')).toEqual(['Ghost', 'Nextcloud', 'Uptime Kuma', 'WordPress']);
	});
	it('finds by name, tag, description and slug, whatever the marks', () => {
		expect(names('uptime-kuma')).toEqual(['Uptime Kuma']);
		expect(names('KUMA')).toEqual(['Uptime Kuma']);
		expect(names('calendar')).toEqual(['Nextcloud']);
		expect(names('blog')).toEqual(['Ghost', 'WordPress']);
		expect(names('press word')).toEqual(['WordPress']);
		expect(names('nothing')).toEqual([]);
	});
	it('searches the descriptions in every language', () => {
		const translations = { id: { description: 'Berkas, kalender, dan kontak.' } };
		const files = app('Nextcloud', { description: 'Files, calendars.', translations });
		for (const word of ['calendar', 'kalender', 'Berkas'])
			expect(findApps([files], word), word).toHaveLength(1);
		expect(findApps([files], 'Kalendar')).toEqual([]);
	});
	it('puts a name before a tag and a tag before the description', () => {
		const found = findApps(
			[
				app('Zeta', { description: 'Talks to mail.' }),
				app('Beta', { tags: ['mail'] }),
				app('Webmail'),
				app('Mailer')
			],
			'mail'
		);
		expect(found.map((one) => one.name)).toEqual(['Mailer', 'Webmail', 'Beta', 'Zeta']);
	});
	it('narrows by category, and offers only those with an app', () => {
		expect(names('', 'website')).toEqual(['Ghost', 'WordPress']);
		expect(names('ghost', 'files')).toEqual([]);
		expect(categoriesOf(APPS, ['ai', 'files', 'website', 'monitoring'])).toEqual([
			'files',
			'website',
			'monitoring'
		]);
	});
	it('opens with the popular ones, then all by what they are for, also of a category it does not know', () => {
		const later = app('Doom', { category: 'games' as AppSummary['category'] });
		const groups = inGroups(
			[...findApps(APPS, ''), later],
			['files', 'website', 'monitoring', 'other']
		);
		expect(groups.map(({ category, apps }) => [category, ...apps.map((one) => one.name)])).toEqual([
			['popular', 'WordPress', 'Nextcloud', 'Ghost', 'Uptime Kuma'],
			['files', 'Nextcloud'],
			['website', 'Ghost', 'WordPress'],
			['monitoring', 'Uptime Kuma'],
			['other', 'Doom']
		]);
	});
});

describe('a name for the project', () => {
	it('is the app, or the next number', () => {
		expect(freeName('Ghost', [])).toBe('Ghost');
		expect(freeName('Ghost', ['ghost '])).toBe('Ghost 2');
		expect(freeName('Ghost', ['Ghost', 'GHOST 2'])).toBe('Ghost 3');
	});
	it('comes from the file, or from what the file is called', () => {
		expect(nameOf('name: shop\nservices:\n', null)).toBe('shop');
		expect(nameOf('name: "my shop" # x\n', 'other.yml')).toBe('my shop');
		expect(nameOf('services:\n  a:\n    name: x\n', 'umami.yaml')).toBe('umami');
		expect(nameOf('services:\n', 'docker-compose.prod.yml')).toBe('');
		expect(nameOf('services:\n', 'compose.yaml')).toBe('');
		expect(nameOf('services:\n', null)).toBe('');
	});
});

describe('questions', () => {
	const question = (name: string, extra: Partial<AppQuestion> = {}): AppQuestion => ({
		name,
		label: name,
		type: 'text',
		choices: [],
		default: null,
		optional: false,
		generated: false,
		...extra
	});
	const ALL = [question('A'), question('B', { default: 'x' }), question('C', { optional: true })];
	it('asks only for what has no default and is not optional', () => {
		expect(unanswered(ALL, {}).map((one) => one.name)).toEqual(['A']);
		expect(unanswered(ALL, { A: '  ' }).map((one) => one.name)).toEqual(['A']);
		expect(unanswered(ALL, { A: 'y' })).toEqual([]);
	});
	it('sends what was typed and is not the default', () => {
		expect(answers(ALL, { A: 'y', B: 'x', C: '' })).toEqual({ A: 'y' });
		expect(answers(ALL, { B: 'z', C: 'c', D: 'not asked' })).toEqual({ B: 'z', C: 'c' });
	});
});

describe('the texts in a language', () => {
	const QUESTION: AppQuestion = {
		name: 'TIMEZONE',
		label: 'Time zone',
		type: 'text',
		choices: [],
		default: 'UTC',
		optional: false,
		generated: false
	};
	const ID = { id: { description: 'Berkas.', ask: { TIMEZONE: 'Zona waktu' } } };
	it('takes what is there, and leaves the rest to the original', () => {
		expect(textsIn(ID, 'id').description).toBe('Berkas.');
		expect(textsIn(ID, 'id').note).toBeUndefined();
		expect(textsIn(ID, 'en')).toEqual({});
		expect(textsIn(undefined, 'id')).toEqual({});
	});
	it('asks in that language, and in English what it has no words for', () => {
		const other = { ...QUESTION, name: 'REGION', label: 'Region' };
		const labels = (locale: string) =>
			questionsIn([QUESTION, other], ID, locale).map((one) => one.label);
		expect(labels('id')).toEqual(['Zona waktu', 'Region']);
		expect(labels('en')).toEqual(['Time zone', 'Region']);
	});
});

describe('the two files', () => {
	it('reads oxarium.json, or says that it is not JSON', () => {
		expect(readSettings(' \n')).toEqual({ ok: true, settings: undefined });
		expect(readSettings('{"name":"x"}')).toEqual({ ok: true, settings: { name: 'x' } });
		expect(readSettings('[1]')).toEqual({ ok: false, line: 1 });
		expect(readSettings('{\n "a": 1,\n}').ok).toBe(false);
	});
	it('tells them apart by name, else by their beginning', () => {
		expect(isSettingsFile('oxarium.json', '')).toBe(true);
		expect(isSettingsFile('docker-compose.yml', '{}')).toBe(false);
		expect(isSettingsFile('pasted', ' {"a":1}')).toBe(true);
		expect(isSettingsFile('pasted', 'services:')).toBe(false);
	});
	it('knows where a line stands', () => {
		const text = 'ab\ncde\n\nf';
		expect(lineRange(text, 1)).toEqual({ start: 0, end: 2 });
		expect(lineRange(text, 2)).toEqual({ start: 3, end: 6 });
		expect(lineRange(text, 3)).toEqual({ start: 7, end: 7 });
		expect(lineRange(text, 99)).toEqual({ start: 8, end: 9 });
	});
	it('lists findings from top to bottom, those without a line last', () => {
		const at = (line: number | null): AppFinding => ({
			service: null,
			key: null,
			line,
			column: null,
			code: 'not_followed',
			message: ''
		});
		expect(inOrder([at(null), at(9), at(2)]).map((one) => one.line)).toEqual([2, 9, null]);
	});
});
