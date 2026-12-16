<script lang="ts">
	/** A four-pointed glint beside the NEW badge. Decorative. */
	let { class: className = '' }: { class?: string } = $props();
</script>

<svg viewBox="0 0 12 12" fill="currentColor" class={className} aria-hidden="true">
	<path d="M6 0c.4 3 1.6 4.6 6 6-4.4 1.4-5.6 3-6 6-.4-3-1.6-4.6-6-6 4.4-1.4 5.6-3 6-6z" />
</svg>
