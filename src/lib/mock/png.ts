// A small PNG encoder for the mock's sample files (an uploaded transfer slip). 8-bit grayscale,
// stored (uncompressed) deflate blocks: enough for a flat drawing, with no library.

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
	let c = 0xffffffff;
	for (const byte of bytes) c = CRC[(c ^ byte) & 0xff]! ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
	let a = 1;
	let b = 0;
	for (const byte of bytes) {
		a = (a + byte) % 65521;
		b = (b + a) % 65521;
	}
	return ((b << 16) | a) >>> 0;
}

const u32 = (value: number) =>
	Uint8Array.of(value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);

function concat(parts: Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
	const body = concat([new TextEncoder().encode(type), data]);
	return concat([u32(data.length), body, u32(crc32(body))]);
}

/** zlib stream of stored blocks (at most 65535 bytes each). */
function stored(data: Uint8Array): Uint8Array {
	const parts: Uint8Array[] = [Uint8Array.of(0x78, 0x01)];
	for (let at = 0; at < data.length; at += 0xffff) {
		const block = data.subarray(at, at + 0xffff);
		const last = at + 0xffff >= data.length ? 1 : 0;
		const length = block.length;
		parts.push(
			Uint8Array.of(last, length & 0xff, length >>> 8, ~length & 0xff, (~length >>> 8) & 0xff),
			block
		);
	}
	parts.push(u32(adler32(data)));
	return concat(parts);
}

/** Encodes `width` × `height` gray pixels (0 = black, 255 = white, row by row). */
export function grayPng(width: number, height: number, pixels: Uint8Array): Uint8Array {
	const rows = new Uint8Array(height * (width + 1));
	for (let y = 0; y < height; y++) {
		// Each row starts with its filter type (0 = none).
		rows.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
	}
	const header = concat([u32(width), u32(height), Uint8Array.of(8, 0, 0, 0, 0)]);
	return concat([
		Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
		chunk('IHDR', header),
		chunk('IDAT', stored(rows)),
		chunk('IEND', new Uint8Array())
	]);
}

/**
 * A drawing that reads as a transfer slip: a header band, lines of "text" and an amount box.
 * `seed` varies the line lengths, so two payments do not show the same picture.
 */
export function sampleSlip(seed: number): Uint8Array {
	const width = 240;
	const height = 320;
	const pixels = new Uint8Array(width * height).fill(250);
	const rect = (x: number, y: number, w: number, h: number, shade: number) => {
		for (let row = y; row < y + h; row++) pixels.fill(shade, row * width + x, row * width + x + w);
	};
	rect(0, 0, width, 44, 60);
	rect(16, 16, 96, 12, 235);
	let state = seed >>> 0 || 1;
	const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
	for (let line = 0; line < 7; line++) {
		const y = 68 + line * 26;
		rect(16, y, 56 + Math.floor(next() * 24), 8, 170);
		rect(128, y, 48 + Math.floor(next() * 48), 8, 110);
	}
	rect(16, 258, width - 32, 1, 200);
	rect(16, 276, 64, 12, 170);
	rect(120, 272, 104, 20, 40);
	return grayPng(width, height, pixels);
}
