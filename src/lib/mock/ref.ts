// The project's ref and the seeded numbers behind it, apart from the rest of
// the mock so that any of it can import them without a cycle.
import type { MockProject } from './db';

/** Deterministic pseudo-random numbers, so sample data is stable across reloads. */
export function random(seed: number) {
	let state = seed >>> 0 || 1;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** The project's ref: 10 characters, as the server gives every project. */
export function projectRef(project: MockProject): string {
	const rand = random(
		[...project.id].reduce((hash, ch) => Math.imul(hash, 31) + ch.charCodeAt(0), 7)
	);
	const letters = 'abcdefghijkmnpqrstuvwxyz';
	const all = `${letters}23456789`;
	let ref = letters[Math.floor(rand() * letters.length)] ?? 'k';
	while (ref.length < 10) ref += all[Math.floor(rand() * all.length)] ?? 'x';
	return ref;
}
