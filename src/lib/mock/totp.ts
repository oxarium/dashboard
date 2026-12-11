// RFC 6238 TOTP (SHA-1, 30 s, 6 digits) for the development mock, so a real authenticator app works.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
	let bits = 0;
	let value = 0;
	let out = '';
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			out += ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
	return out;
}

export function base32Decode(input: string): Uint8Array {
	const clean = input.replace(/=+$/, '').toUpperCase();
	const out: number[] = [];
	let bits = 0;
	let value = 0;
	for (const char of clean) {
		const index = ALPHABET.indexOf(char);
		if (index === -1) continue;
		value = (value << 5) | index;
		bits += 5;
		if (bits >= 8) {
			out.push((value >>> (bits - 8)) & 255);
			bits -= 8;
		}
	}
	return new Uint8Array(out);
}

export function randomSecret(): string {
	return base32Encode(crypto.getRandomValues(new Uint8Array(20)));
}

async function hotp(secret: string, counter: number): Promise<string> {
	const key = await crypto.subtle.importKey(
		'raw',
		base32Decode(secret) as BufferSource,
		{ name: 'HMAC', hash: 'SHA-1' },
		false,
		['sign']
	);
	const message = new ArrayBuffer(8);
	const view = new DataView(message);
	view.setUint32(0, Math.floor(counter / 2 ** 32));
	view.setUint32(4, counter >>> 0);
	const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, message));
	const offset = (mac[mac.length - 1] ?? 0) & 0x0f;
	const binary =
		(((mac[offset] ?? 0) & 0x7f) << 24) |
		((mac[offset + 1] ?? 0) << 16) |
		((mac[offset + 2] ?? 0) << 8) |
		(mac[offset + 3] ?? 0);
	return String(binary % 1_000_000).padStart(6, '0');
}

export async function totpNow(secret: string, at = Date.now()): Promise<string> {
	return hotp(secret, Math.floor(at / 30_000));
}

/** Accepts the current step and one step either side (clock drift). */
export async function verifyTotp(secret: string, code: string, at = Date.now()): Promise<boolean> {
	if (!/^\d{6}$/.test(code)) return false;
	const step = Math.floor(at / 30_000);
	for (const drift of [0, -1, 1]) {
		if ((await hotp(secret, step + drift)) === code) return true;
	}
	return false;
}
