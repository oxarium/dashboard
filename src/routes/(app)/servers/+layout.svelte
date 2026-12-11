<script lang="ts">
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const shell = useShell();
</script>

<!-- The operator role can be revoked while the page is open (by someone else, or oneself). -->
{#if shell.operator}
	{@render children()}
{/if}
