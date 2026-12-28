import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/public', () => ({ PUBLIC_API_URL: 'https://api.example.com' }));
const { openTerminal } = await import('./terminal');

/** The server's end of the socket, played by the test. */
class FakeSocket extends EventTarget {
	static readonly OPEN = 1;
	static last: FakeSocket;
	readyState = 0;
	binaryType = '';
	sent: (string | Uint8Array)[] = [];

	constructor(
		readonly url: string,
		readonly protocol: string
	) {
		super();
		FakeSocket.last = this;
	}
	send(data: string | Uint8Array) {
		this.sent.push(data);
	}
	close() {
		this.readyState = 3;
	}

	opens() {
		this.readyState = 1;
		this.dispatchEvent(new Event('open'));
	}
	says(message: unknown) {
		this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
	}
	prints(bytes: number, channel = 1) {
		const piece = new Uint8Array(bytes + 1).fill(120);
		piece[0] = channel;
		this.dispatchEvent(new MessageEvent('message', { data: piece.buffer }));
	}
	drops() {
		this.readyState = 3;
		this.dispatchEvent(new Event('close'));
	}
	words() {
		return this.sent
			.filter((one) => typeof one === 'string')
			.map((one): unknown => JSON.parse(one));
	}
}

const target = { environmentId: 'env-1', serviceId: 'svc-1', instanceId: null };
const size = { cols: 120, rows: 40 };
function open(place: Parameters<typeof openTerminal>[0] = target) {
	const handlers = {
		started: vi.fn(),
		output: vi.fn<(bytes: Uint8Array, shown: () => void) => void>(),
		ended: vi.fn(),
		refused: vi.fn()
	};
	const session = openTerminal(place, size, handlers);
	return { session, handlers, socket: FakeSocket.last };
}

beforeEach(() => vi.stubGlobal('WebSocket', FakeSocket));

describe('openTerminal', () => {
	it('asks for a shell of the terminal’s size at the API’s own address', () => {
		const { socket, handlers } = open();
		expect(socket.url).toBe('wss://api.example.com/v1/environments/env-1/services/svc-1/terminal');
		expect(socket.protocol).toBe('oxarium-exec.v1');
		expect(socket.sent).toEqual([]);
		socket.opens();
		expect(socket.words()).toEqual([
			{ start: { command: null, terminal: { cols: 120, rows: 40 }, instance_id: null } }
		]);
		socket.says({ started: { instance_id: 'one' } });
		expect(handlers.started).toHaveBeenCalledOnce();
	});

	it('sends what is typed on channel 0, in pieces that fit a message', () => {
		const { socket, session } = open();
		session.type('too early');
		socket.opens();
		socket.sent = [];
		session.type('ls é\r');
		expect(socket.sent).toEqual([new Uint8Array([0, 108, 115, 32, 0xc3, 0xa9, 13])]);
		socket.sent = [];
		session.type('x'.repeat(70_000));
		const pieces = socket.sent as Uint8Array[];
		expect(pieces.map((one) => one.length)).toEqual([32_768, 32_768, 4_467]);
		expect(pieces.every((one) => one[0] === 0)).toBe(true);
		socket.sent = [];
		session.report('\x1b[M\xff');
		expect(socket.sent).toEqual([new Uint8Array([0, 0x1b, 0x5b, 0x4d, 0xff])]);
		session.resize(80, 24);
		expect(socket.words()).toEqual([{ resize: { cols: 80, rows: 24 } }]);
	});

	it('tells the server to wait while the screen is behind, and to go on once it is not', () => {
		const { socket, handlers } = open();
		socket.opens();
		socket.sent = [];
		const shown: (() => void)[] = [];
		handlers.output.mockImplementation((_, done) => void shown.push(done));
		for (let i = 0; i < 33; i++) socket.prints(32_767, i % 2 ? 1 : 2);
		expect(handlers.output).toHaveBeenCalledTimes(33);
		expect(handlers.output.mock.calls[0][0]).toHaveLength(32_767);
		expect(socket.words()).toEqual([{ pause: true }]);
		for (const done of shown.splice(0, 28)) done();
		expect(socket.words()).toEqual([{ pause: true }]);
		for (const done of shown) done();
		expect(socket.words()).toEqual([{ pause: true }, { pause: false }]);
	});

	it("asks for one in a sandbox at the sandbox's own address", () => {
		const { socket } = open({ sandboxId: 'box-1' });
		expect(socket.url).toBe('wss://api.example.com/v1/sandboxes/box-1/terminal');
		socket.opens();
		expect(socket.words()).toEqual([
			{ start: { command: null, terminal: { cols: 120, rows: 40 } } }
		]);
	});

	it('ends once, with the code or with what happened', () => {
		const own = open();
		own.socket.opens();
		own.socket.says({ ended: { exit_code: 3, problem: null } });
		own.socket.drops();
		expect(own.handlers.ended.mock.calls).toEqual([[{ exitCode: 3, problem: null }]]);

		const lost = open();
		lost.socket.opens();
		lost.socket.drops();
		expect(lost.handlers.ended.mock.calls).toEqual([[{ exitCode: null, problem: 'lost' }]]);

		const closed = open();
		closed.socket.opens();
		closed.session.close();
		closed.socket.drops();
		closed.socket.prints(1);
		expect(closed.handlers.ended).not.toHaveBeenCalled();
		expect(closed.handlers.output).not.toHaveBeenCalled();
	});

	it('gives a refusal as the problem it is', async () => {
		const { socket, handlers } = open();
		socket.opens();
		socket.says({
			refused: { type: 'about:blank', title: 'Conflict', status: 409, code: 'service_not_running' }
		});
		socket.drops();
		await vi.waitFor(() => expect(handlers.refused).toHaveBeenCalledOnce());
		expect(handlers.refused.mock.calls[0][0]).toMatchObject({ code: 'service_not_running' });
		expect(handlers.ended).not.toHaveBeenCalled();
	});
});
