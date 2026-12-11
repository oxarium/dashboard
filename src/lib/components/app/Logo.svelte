<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	let { size = 24 }: { size?: number } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 32 32"
	role="img"
	aria-label={m.app_name()}
	class="shrink-0"
>
	<rect width="32" height="32" rx="7" class="fill-accent-9" />
	<path d="M9 9h8.5a5.5 5.5 0 0 1 0 11H13v3H9zm4 3.5v4h4.3a2 2 0 0 0 0-4z" fill="#fff" />
</svg>
