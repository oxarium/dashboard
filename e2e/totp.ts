import { createHmac } from 'node:crypto';

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s) for a base32 secret. */
export function totp(secret: string, at = Date.now()): { code: string; step: number } {
	const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
	const clean = secret.replace(/[\s=]/g, '').toUpperCase();
	let bits = '';
	for (const char of clean) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
	const bytes = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
	const step = Math.floor(at / 1000 / 30);
	const counter = Buffer.alloc(8);
	counter.writeBigUInt64BE(BigInt(step));
	const hmac = createHmac('sha1', bytes).update(counter).digest();
	const offset = hmac[hmac.length - 1] & 0xf;
	const value = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
	return { code: value.toString().padStart(6, '0'), step };
}

/** A code from a later time step than `usedStep` (servers refuse to accept a code twice). */
export async function freshTotp(secret: string, usedStep: number) {
	let next = totp(secret);
	while (next.step <= usedStep) {
		await new Promise((resolve) => setTimeout(resolve, 1000));
		next = totp(secret);
	}
	return next;
}

/** TOTP secret of the demo owner in the mock (`DEMO_TOTP_SECRET` in src/lib/mock/db.ts). */
export const DEMO_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DP';
