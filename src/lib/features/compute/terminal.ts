import { PUBLIC_API_URL } from '$app/env/public';
import { loadErrorCopy, toApiError } from '#lib/api/errors.js';
import type { components } from '#lib/api/schema-draft.js';
import './errors';

/** Why a process ended when it did not end itself; `lost`: the connection went, nobody can say. */
export type TerminalProblem = components['schemas']['TerminalProblem'] | 'lost';

export interface TerminalEnd {
	/** What the process left with; null when it did not end by itself. */
	exitCode: number | null;
	problem: TerminalProblem | null;
}

export interface TerminalHandlers {
	started(): void;
	/** What the process printed. `shown` is called when it is on the screen. */
	output(bytes: Uint8Array, shown: () => void): void;
	/** Once, and the last thing that is heard. */
	ended(end: TerminalEnd): void;
	/** The server says no (nothing runs, too many are open, no access). Nothing follows. */
	refused(error: unknown): void;
}

export interface TerminalSession {
	/** What was typed or pasted. */
	type(text: string): void;
	/** What a program asked the terminal to report as bytes (the mouse). */
	report(bytes: string): void;
	resize(cols: number, rows: number): void;
	close(): void;
}

/** Where a shell can be opened: in a service's container, or in a sandbox. */
export type TerminalPlace =
	{ environmentId: string; serviceId: string; instanceId: string | null } | { sandboxId: string };

const PROTOCOL = 'oxarium-exec.v1';
/** Channels of a binary message, its first byte. */
const STDIN = 0;
/** The most that one message carries. */
const PIECE = 32 * 1024;
/**
 * A browser takes in whatever a WebSocket brings, also when the screen is far behind. Above the
 * first number the server is told to wait, below the second to go on.
 */
const HIGH = 1024 * 1024;
const LOW = 128 * 1024;

function address(place: TerminalPlace): string {
	const path =
		'sandboxId' in place
			? `/v1/sandboxes/${encodeURIComponent(place.sandboxId)}`
			: `/v1/environments/${encodeURIComponent(place.environmentId)}/services/${encodeURIComponent(place.serviceId)}`;
	const url = new URL(`${path}/terminal`, PUBLIC_API_URL || window.location.origin);
	url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
	return url.href;
}

/**
 * A shell in a service's running container or in a sandbox (`GET …/terminal`, contract `exec.md`
 * and `sandboxes.md`): the first message says what to start, then bytes go both ways, each message
 * with its channel in front.
 */
export function openTerminal(
	place: TerminalPlace,
	size: { cols: number; rows: number },
	handlers: TerminalHandlers
): TerminalSession {
	const socket = new WebSocket(address(place), PROTOCOL);
	socket.binaryType = 'arraybuffer';
	const encoder = new TextEncoder();
	let over = false;
	let waiting = 0;
	let paused = false;

	const say = (message: unknown) => {
		if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
	};
	const send = (bytes: Uint8Array) => {
		for (let at = 0; at < bytes.length && socket.readyState === WebSocket.OPEN; at += PIECE - 1) {
			const piece = bytes.subarray(at, at + PIECE - 1);
			const message = new Uint8Array(piece.length + 1);
			message[0] = STDIN;
			message.set(piece, 1);
			socket.send(message);
		}
	};
	const finish = (tell: () => void) => {
		if (over) return;
		over = true;
		tell();
		socket.close();
	};

	function heard(text: string): void {
		let message: {
			started?: unknown;
			ended?: { exit_code: number | null; problem: TerminalProblem | null };
			refused?: unknown;
		};
		try {
			message = JSON.parse(text) as typeof message;
		} catch {
			return;
		}
		const { started, ended, refused } = message;
		if (started) handlers.started();
		else if (ended)
			finish(() => handlers.ended({ exitCode: ended.exit_code, problem: ended.problem }));
		else if (refused)
			finish(() => void loadErrorCopy().then(() => handlers.refused(toApiError(refused))));
	}

	socket.addEventListener('open', () =>
		say({
			start: {
				command: null,
				terminal: { cols: size.cols, rows: size.rows },
				...('sandboxId' in place ? {} : { instance_id: place.instanceId })
			}
		})
	);
	socket.addEventListener('message', ({ data }: MessageEvent<string | ArrayBuffer>) => {
		if (over) return;
		if (typeof data === 'string') return heard(data);
		const bytes = new Uint8Array(data, 1);
		waiting += bytes.length;
		if (!paused && waiting > HIGH) {
			paused = true;
			say({ pause: true });
		}
		handlers.output(bytes, () => {
			waiting -= bytes.length;
			if (paused && waiting < LOW) {
				paused = false;
				say({ pause: false });
			}
		});
	});
	socket.addEventListener('close', () =>
		finish(() => handlers.ended({ exitCode: null, problem: 'lost' }))
	);

	return {
		type: (text) => send(encoder.encode(text)),
		report: (bytes) => send(Uint8Array.from(bytes, (one) => one.charCodeAt(0) & 0xff)),
		resize: (cols, rows) => say({ resize: { cols, rows } }),
		close: () => finish(() => undefined)
	};
}
