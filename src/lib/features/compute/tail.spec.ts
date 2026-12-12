import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/public', () => ({ PUBLIC_API_URL: '' }));
const { sseParser } = await import('./tail');

describe('sseParser', () => {
	it('reads events, whatever the chunking', () => {
		const text =
			'event: line\ndata: {"line":"a"}\n\nevent: ping\ndata: {}\n\nevent: line\ndata: {"line":"b"}\n\n';
		const whole = sseParser()(text);
		expect(whole).toEqual([
			{ event: 'line', data: '{"line":"a"}' },
			{ event: 'ping', data: '{}' },
			{ event: 'line', data: '{"line":"b"}' }
		]);
		for (const size of [1, 2, 3, 7, 16]) {
			const parse = sseParser();
			const events = [];
			for (let at = 0; at < text.length; at += size)
				events.push(...parse(text.slice(at, at + size)));
			expect(events, `chunks of ${size}`).toEqual(whole);
		}
	});

	it('handles CRLF, comments, several data lines and events without a name', () => {
		const parse = sseParser();
		expect(
			parse(': keep-alive\r\n\r\ndata: one\r\ndata: two\r\n\r\nid: 7\nretry: 100\ndata:x\n\n')
		).toEqual([
			{ event: 'message', data: 'one\ntwo' },
			{ event: 'message', data: 'x' }
		]);
	});

	it('keeps an unfinished event until its empty line arrives', () => {
		const parse = sseParser();
		expect(parse('event: line\ndata: {"line":"a"}\n')).toEqual([]);
		expect(parse('\n')).toEqual([{ event: 'line', data: '{"line":"a"}' }]);
	});
});
