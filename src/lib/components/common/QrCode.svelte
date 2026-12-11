<script lang="ts">
	import { encode } from 'uqr';

	/** QR code drawn as one SVG path (no innerHTML, CSP-safe). Always dark on white for scanners. */
	let { value, label, size = 176 }: { value: string; label: string; size?: number } = $props();

	const qr = $derived(encode(value, { ecc: 'M', border: 2 }));
	const path = $derived.by(() => {
		let d = '';
		qr.data.forEach((row, y) => {
			row.forEach((dark, x) => {
				if (dark) d += `M${x} ${y}h1v1h-1z`;
			});
		});
		return d;
	});
</script>

<svg
	role="img"
	aria-label={label}
	width={size}
	height={size}
	viewBox="0 0 {qr.size} {qr.size}"
	shape-rendering="crispEdges"
	class="rounded-lg border bg-white"
>
	<path d={path} fill="#000" />
</svg>
