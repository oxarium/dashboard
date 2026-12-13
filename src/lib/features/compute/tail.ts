import { PUBLIC_API_URL } from '$app/env/public';
import { loadErrorCopy, toApiError } from '#lib/api/errors.js';
import type { LogLine } from './api';

export interface SseEvent {
	event: string;
	data: string;
}

/**
 * Server-Sent Events from text chunks. Returns a function to feed chunks to; it answers the
 * events completed by each chunk. Lines may end in LF or CRLF; comments and unknown fields are
 * skipped; an event ends at an empty line.
 */
export function sseParser(): (chunk: string) => SseEvent[] {
	let buffer = '';
	let event = '';
	let data: string[] = [];
	return (chunk) => {
		buffer += chunk;
		const events: SseEvent[] = [];
		let end: number;
		while ((end = buffer.indexOf('\n')) >= 0) {
			const line = buffer.slice(0, end).replace(/\r$/, '');
			buffer = buffer.slice(end + 1);
			if (line === '') {
				if (data.length > 0) events.push({ event: event || 'message', data: data.join('\n') });
				event = '';
				data = [];
			} else if (line.startsWith('event:')) {
				event = line.slice(6).trim();
			} else if (line.startsWith('data:')) {
				data.push(line.slice(5).replace(/^ /, ''));
			}
		}
		return events;
	};
}

export type TailState = 'connecting' | 'live' | 'reconnecting';

export interface TailHandlers {
	lines(lines: LogLine[]): void;
	state(state: TailState): void;
	/** The server refused (too many tails, no access): the tail has stopped. */
	refused(error: unknown): void;
}

/** A silent stream is a dead one: the server pings every 15 s. */
const SILENCE = 40_000;

/**
 * Follows the environment's logs as they are printed (`GET …/logs/stream`). Reconnects by itself
 * with a growing pause when the connection drops; stops for good when the server refuses.
 * Returns the function that stops it.
 */
export function openTail(
	environmentId: string,
	serviceId: string,
	handlers: TailHandlers
): () => void {
	const controller = new AbortController();
	let attempt = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function connect(): Promise<void> {
		handlers.state(attempt === 0 ? 'connecting' : 'reconnecting');
		const connection = new AbortController();
		const abort = () => connection.abort();
		controller.signal.addEventListener('abort', abort);
		let watchdog: ReturnType<typeof setTimeout> | undefined;
		const heard = () => {
			clearTimeout(watchdog);
			watchdog = setTimeout(abort, SILENCE);
		};
		try {
			const query = serviceId ? `?service_id=${encodeURIComponent(serviceId)}` : '';
			const response = await globalThis.fetch(
				`${PUBLIC_API_URL}/v1/environments/${encodeURIComponent(environmentId)}/logs/stream${query}`,
				{
					credentials: 'include',
					headers: { Accept: 'text/event-stream' },
					signal: connection.signal
				}
			);
			if (response.status >= 400 && response.status < 500) {
				let problem: unknown;
				try {
					problem = await response.json();
				} catch {
					problem = undefined;
				}
				await loadErrorCopy();
				handlers.refused(toApiError(problem, response));
				return;
			}
			if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
			handlers.state('live');
			attempt = 0;
			heard();
			const parse = sseParser();
			const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				heard();
				const lines: LogLine[] = [];
				for (const event of parse(value)) {
					if (event.event !== 'line') continue;
					try {
						lines.push(JSON.parse(event.data) as LogLine);
					} catch {
						// A line that is not JSON is skipped, the tail goes on.
					}
				}
				if (lines.length > 0) handlers.lines(lines);
			}
		} catch {
			// Dropped or timed out: try again below.
		} finally {
			clearTimeout(watchdog);
			controller.signal.removeEventListener('abort', abort);
		}
		if (controller.signal.aborted) return;
		attempt += 1;
		handlers.state('reconnecting');
		timer = setTimeout(() => void connect(), Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5)));
	}

	void connect();
	return () => {
		clearTimeout(timer);
		controller.abort();
	};
}
