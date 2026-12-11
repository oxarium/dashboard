<script lang="ts">
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const shell = useShell();
</script>

{#if shell.project}
	{@render children()}
{/if}
