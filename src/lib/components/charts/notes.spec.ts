import { describe, expect, it } from 'vitest';
import { pointNotes } from './notes';

const STEP = 600_000;
const from = Date.parse('2026-12-14T00:40:00Z');

describe('pointNotes', () => {
	// The 17b demo: two wakes in one 10-minute step crashed the table view (each_key_duplicate).
	it('merges two of the same marker in one step', () => {
		const notes = pointNotes(
			from,
			STEP,
			[],
			[
				{ at: '2026-12-14T00:42:15Z', label: 'Woke up' },
				{ at: '2026-12-14T00:47:28Z', label: 'Woke up' },
				{ at: '2026-12-14T00:48:00Z', label: 'Out of memory', tone: 'danger' }
			]
		);
		expect(notes).toEqual([
			{ text: 'Woke up ×2', danger: false },
			{ text: 'Out of memory', danger: true }
		]);
		expect(new Set(notes.map((n) => n.text)).size).toBe(notes.length);
	});

	it('takes bands over the step and markers inside it only', () => {
		const notes = pointNotes(
			from,
			STEP,
			[
				{
					from: '2026-12-14T00:30:00Z',
					to: '2026-12-14T00:41:00Z',
					label: 'Asleep',
					tone: 'muted'
				},
				{ from: '2026-12-14T00:45:00Z', to: null, label: 'Asleep', tone: 'muted' },
				{ from: '2026-12-14T00:10:00Z', to: '2026-12-14T00:40:00Z', label: 'Down', tone: 'danger' }
			],
			[{ at: '2026-12-14T00:50:00Z', label: 'Woke up' }]
		);
		expect(notes).toEqual([{ text: 'Asleep ×2', danger: false }]);
	});
});
