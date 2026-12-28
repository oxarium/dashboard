// The terminal's WebSocket (contract exec.md, `oxarium-exec.v1`), answered in the browser: a
// small shell that knows enough words to look around in a container of the sample workspace, or in
// a sandbox (contract sandboxes.md).
import type { ServiceRuntime } from '#lib/features/compute/api.js';
import type { MockDb } from './db';
import type { MockSandbox } from './sandboxes';

const PATH = /^\/v1\/environments\/([^/]+)\/services\/([^/]+)\/terminal$/;
const SANDBOX = /^\/v1\/sandboxes\/([^/]+)\/terminal$/;

interface Place {
	user: string;
	folder: string;
	/** A name that ends in a slash is a folder. */
	files: readonly string[];
	env: Record<string, string>;
}

function placeOf(service: ServiceRuntime): Place {
	const image = service.image ?? '';
	if (image.includes('wordpress'))
		return {
			user: 'www-data',
			folder: '/var/www/html',
			files: ['index.php', 'wp-admin/', 'wp-config.php', 'wp-content/', 'wp-includes/'],
			env: { WORDPRESS_DB_HOST: 'db', WORDPRESS_DB_NAME: 'wordpress' }
		};
	return {
		user: 'app',
		folder: '/app',
		files: ['node_modules/', 'package.json', 'public/', 'server.js'],
		env: { NODE_ENV: 'production', PORT: '8080' }
	};
}

/** A sandbox has nothing of the project: what its image brings, and what somebody has put into it. */
const sandboxPlace = (sandbox: MockSandbox): Place => ({
	user: 'root',
	folder: sandbox.folder,
	files: sandbox.labels.task ? ['data.csv', 'main.py'] : [],
	env: {}
});

/** What a terminal is opened in. */
interface Target {
	/** Its name in the prompt. */
	name: string;
	place: Place;
	/** How long it takes until the shell is there (ms). */
	wait: number;
	instance: string | null;
}

const BLUE = '\x1b[1;34m';
const PLAIN = '\x1b[0m';

/** Lines in, lines out: what a person types until Enter, and what comes back. */
class Shell {
	#line = '';
	#cols = 80;
	#rows = 24;

	constructor(
		private readonly name: string,
		private readonly place: Place,
		private readonly print: (text: string) => void,
		private readonly exit: (code: number) => void
	) {
		this.#prompt();
	}

	size(cols: number, rows: number): void {
		[this.#cols, this.#rows] = [cols, rows];
	}

	type(text: string): void {
		// Arrow keys and other sequences mean nothing here.
		// eslint-disable-next-line no-control-regex
		for (const key of text.replace(/\x1b(\[[0-9;]*[A-Za-z~]|O.)/g, '')) {
			if (key === '\r') {
				this.print('\r\n');
				this.#run(this.#line.trim());
				this.#line = '';
			} else if (key === '\x7f') {
				if (this.#line) this.print('\b \b');
				this.#line = this.#line.slice(0, -1);
			} else if (key === '\x03') {
				this.#line = '';
				this.print('^C\r\n');
				this.#prompt();
			} else if (key === '\x04') {
				if (!this.#line) this.exit(0);
			} else if (key >= ' ') {
				this.#line += key;
				this.print(key);
			}
		}
	}

	#prompt(): void {
		this.print(`${this.place.user}@${this.name}:${this.place.folder}$ `);
	}

	#run(line: string): void {
		const [word, ...rest] = line.split(/\s+/);
		if (word === 'exit') return this.exit(Number(rest[0] ?? 0) || 0);
		const said = this.#answer(word, rest);
		if (said) this.print(`${said.replaceAll('\n', '\r\n')}\r\n`);
		this.#prompt();
	}

	#answer(word: string, rest: string[]): string {
		const { user, folder, files, env } = this.place;
		const all = { HOME: folder, HOSTNAME: this.name, ...env };
		switch (word) {
			case '':
				return '';
			case 'clear':
				this.print('\x1b[H\x1b[2J\x1b[3J');
				return '';
			case 'date':
				return new Date().toUTCString();
			case 'echo':
				return rest
					.join(' ')
					.replace(/["']/g, '')
					.replace(/\$(\w+)/g, (_, key: string) => (all as Record<string, string>)[key] ?? '');
			case 'env':
				return Object.entries(all)
					.map(([key, value]) => `${key}=${value}`)
					.join('\n');
			case 'ls':
				return files
					.map((file) => (file.endsWith('/') ? `${BLUE}${file.slice(0, -1)}${PLAIN}` : file))
					.join('  ');
			case 'pwd':
				return folder;
			case 'stty':
				return `${this.#rows} ${this.#cols}`;
			case 'python3': {
				const said = /^-c\s+(['"])print\((.*)\)\1$/.exec(rest.join(' '))?.[2];
				const [, a, b] = /^(\d+)\s*\*\s*(\d+)$/.exec(said ?? '') ?? [];
				return a ? String(Number(a) * Number(b)) : (said ?? 'Python 3.14.2').replace(/['"]/g, '');
			}
			case 'whoami':
				return user;
			default:
				return `sh: 1: ${word}: not found`;
		}
	}
}

/** A `WebSocket` that answers the terminal's path itself and leaves every other to the real one. */
export function mockWebSocket(real: typeof WebSocket, db: () => MockDb): typeof WebSocket {
	class MockWebSocket extends EventTarget {
		static readonly CONNECTING = 0;
		static readonly OPEN = 1;
		static readonly CLOSING = 2;
		static readonly CLOSED = 3;
		readyState = 0;
		binaryType: BinaryType = 'blob';
		#shell: Shell | undefined;

		constructor(url: string | URL, protocols?: string | string[]) {
			super();
			const { pathname } = new URL(url);
			const [path, sandbox] = [PATH.exec(pathname), SANDBOX.exec(pathname)];
			if (!path && !sandbox) return new real(url, protocols) as unknown as MockWebSocket;
			setTimeout(() => {
				if (this.readyState !== 0) return;
				this.readyState = 1;
				this.dispatchEvent(new Event('open'));
			}, 60);
			if (path) {
				const [, environmentId, serviceId] = path;
				this.#find = () => {
					const service = Object.values(db().compute ?? {})
						.flatMap((state) => state.runtimes)
						.find((one) => one.environment_id === environmentId && one.service_id === serviceId);
					if (!service || service.status === 'paused') return 'service_not_running';
					return {
						name: service.service_name,
						place: placeOf(service),
						// A sleeping one takes the time it needs to wake up.
						wait: service.status === 'sleeping' ? 500 : 80,
						instance: service.instances[0]?.id ?? null
					};
				};
			} else {
				this.#find = () => {
					const one = db().sandboxes?.find((each) => each.id === sandbox?.[1]);
					if (one?.state === 'starting') return 'sandbox_starting';
					if (one?.state !== 'running') return 'sandbox_ended';
					const name = one.id.replaceAll('-', '').slice(0, 12);
					return { name, place: sandboxPlace(one), wait: 80, instance: null };
				};
			}
		}

		/** Where it opens, or the code of the refusal. */
		#find: () => Target | string = () => 'service_not_running';

		send(data: string | Uint8Array): void {
			if (this.readyState !== 1) return;
			if (typeof data !== 'string') {
				this.#shell?.type(new TextDecoder().decode(data.subarray(1)));
				return;
			}
			const message = JSON.parse(data) as {
				start?: { terminal: { cols: number; rows: number } };
				resize?: { cols: number; rows: number };
			};
			if (message.resize) this.#shell?.size(message.resize.cols, message.resize.rows);
			if (message.start) this.#start(message.start.terminal);
		}

		close(): void {
			if (this.readyState >= 2) return;
			this.readyState = 3;
			this.#shell = undefined;
			setTimeout(() => this.dispatchEvent(new Event('close')));
		}

		#start(size: { cols: number; rows: number }): void {
			const target = this.#find();
			if (typeof target === 'string') {
				this.#say({
					refused: { status: 409, code: target, title: 'Conflict', type: 'about:blank' }
				});
				return this.close();
			}
			setTimeout(() => {
				if (this.readyState !== 1) return;
				this.#say({ started: { instance_id: target.instance } });
				this.#shell = new Shell(
					target.name,
					target.place,
					(text) => {
						const bytes = new TextEncoder().encode(text);
						const piece = new Uint8Array(bytes.length + 1);
						piece[0] = 1;
						piece.set(bytes, 1);
						this.dispatchEvent(new MessageEvent('message', { data: piece.buffer }));
					},
					(code) => {
						this.#say({ ended: { exit_code: code, problem: null } });
						this.close();
					}
				);
				this.#shell.size(size.cols, size.rows);
			}, target.wait);
		}

		#say(message: unknown): void {
			this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
		}
	}
	return MockWebSocket as unknown as typeof WebSocket;
}
