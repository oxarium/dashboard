import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { grayPng, sampleSlip } from './png';

/** Reads the chunks of a PNG: type and data. */
function chunks(png: Uint8Array) {
	const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
	const out: { type: string; data: Uint8Array }[] = [];
	for (let at = 8; at < png.length;) {
		const length = view.getUint32(at);
		out.push({
			type: new TextDecoder().decode(png.subarray(at + 4, at + 8)),
			data: png.subarray(at + 8, at + 8 + length)
		});
		at += 12 + length;
	}
	return out;
}

describe('grayPng', () => {
	it('writes pixels a real inflater reads back', () => {
		const pixels = Uint8Array.from([0, 64, 128, 255, 10, 20]);
		const parts = chunks(grayPng(3, 2, pixels));
		expect(parts.map((part) => part.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
		// zlib checks the stored-block lengths and the Adler-32 checksum.
		const rows = inflateSync(parts[1]!.data);
		expect([...rows]).toEqual([0, 0, 64, 128, 0, 255, 10, 20]);
	});

	it('splits data larger than one stored block', () => {
		const slip = sampleSlip(7);
		expect([...slip.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
		const rows = inflateSync(chunks(slip)[1]!.data);
		expect(rows.length).toBe(320 * 241);
	});

	it('draws different slips for different payments', () => {
		expect(sampleSlip(1)).not.toEqual(sampleSlip(2));
	});
});
